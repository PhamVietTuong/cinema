<#
.SYNOPSIS
  Installs one release on the server: DB upgrade, in-place file switch, health check, automatic rollback.

.DESCRIPTION
  Called over SSH by .github/workflows/deploy.yml, or by hand:
      powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\deploy-release.ps1 -ReleaseZip C:\cinema\incoming\r42-abc1234.zip -ReleaseId r42-abc1234

  The zip holds api\, web\user\, web\admin\, web\staff\, sql\ and deploy\ (this script, rollback.ps1).
  Server layout (the IIS sites point at the live folders, they never move):
      C:\cinema\api          live API   (IIS site cinema-api)
      C:\cinema\web\user|admin|staff   live web apps (IIS site cinema-web and its /admin, /staff applications)
      C:\cinema\releases\<id>  the extracted release, newest 2 kept
      C:\cinema\previous       snapshot of the live files taken just before the switch (what a rollback restores)
  Order: extract -> stop pool -> snapshot live to
  `previous` -> mirror the release into the live folders -> start pool -> health check. If the health check fails the
  snapshot is restored and the script exits 1.

  Never overwritten by a deploy (they belong to the server, not to the release): api\appsettings.Staging.json (and
  Development/Production), api\web.config, api\logs, any folder named `uploads`.
  The database is never touched: back it up and run cinemabe/sql/upgrade_db.sql by hand before deploying (see README).
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ReleaseZip,
    [Parameter(Mandatory = $true)][string]$ReleaseId,
    [string]$Root = 'C:\cinema',
    [int]$KeepReleases = 2,
    [int]$HealthTimeoutSeconds = 90
)
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration

$apps = @('api', 'web\user', 'web\admin', 'web\staff')
# Files and folders the release must not overwrite (and a mirror must not delete) in the live api folder.
$keepFiles = @('appsettings.Staging.json', 'appsettings.Development.json', 'appsettings.Production.json')

function Log($m) { $line = "{0} {1}" -f (Get-Date -Format 's'), $m; Write-Host $line; Add-Content -Path "$Root\data\logs\deploy.log" -Value $line }
# Detaches a directory junction (releases made by an older script link uploads and logs into C:\cinema\data). Only the link is
# removed, never what it points to; a real folder or a missing path is left alone. No native command, so no stderr surprises.
function Remove-Junction([string]$path) {
    if (Test-Path $path) {
        $item = Get-Item $path -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { [IO.Directory]::Delete($path) }
    }
}
function Wait-Pool([string]$name, [string]$state) {
    for ($i = 0; $i -lt 30; $i++) { if ((Get-WebAppPoolState $name).Value -eq $state) { return }; Start-Sleep -Seconds 1 }
    throw "App pool $name did not reach state $state"
}
# Mirrors $from\<app> into $to\<app> for every app. $protect adds the server-owned api files to the exclusions.
function Copy-Apps([string]$from, [string]$to) {
    foreach ($a in $script:apps) {
        New-Item -ItemType Directory -Force "$to\$a" | Out-Null
        $rc = @("$from\$a", "$to\$a", '/MIR', '/XD', 'uploads', 'logs', '/R:2', '/W:2', '/NFL', '/NDL', '/NJH', '/NJS', '/NP')
        if ($a -eq 'api') { $rc += @('/XF') + $script:keepFiles + 'web.config' }
        robocopy @rc | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "robocopy failed for $a (exit $LASTEXITCODE)" }
    }
    $global:LASTEXITCODE = 0
}
function Test-Health([int]$seconds) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $r = Invoke-WebRequest -Uri 'http://127.0.0.1:5102/health/ready' -UseBasicParsing -TimeoutSec 10
            if ($r.StatusCode -eq 200) {
                $web = Invoke-WebRequest -Uri 'http://127.0.0.1/' -UseBasicParsing -TimeoutSec 10
                $proxy = Invoke-WebRequest -Uri 'http://127.0.0.1/health' -UseBasicParsing -TimeoutSec 10
                if ($web.StatusCode -eq 200 -and $proxy.StatusCode -eq 200) { return $true }
            }
        } catch { }
        Start-Sleep -Seconds 3
    }
    return $false
}

New-Item -ItemType Directory -Force "$Root\data\logs" | Out-Null
$releaseDir = "$Root\releases\$ReleaseId"
$pool = 'cinema-api'
Log "Deploy $ReleaseId started"

# 1. extract
if (Test-Path $releaseDir) {
    # A re-run of the same release id: detach any junction first, or the recursive delete could empty shared data.
    foreach ($j in "$releaseDir\api\wwwroot\uploads", "$releaseDir\api\logs") { Remove-Junction $j }
    Remove-Item $releaseDir -Recurse -Force
}
# The zip is only a carrier: once its content is in releases\<id> it is deleted, also when the extraction fails.
try { Expand-Archive -Path $ReleaseZip -DestinationPath $releaseDir -Force } finally { Remove-Item $ReleaseZip -Force -ErrorAction SilentlyContinue }
foreach ($d in 'api', 'web\user', 'web\admin', 'web\staff', 'sql') {
    if (-not (Test-Path "$releaseDir\$d")) { throw "Release is missing the folder $d" }
}

# 2. switch: snapshot the live files, then mirror the release over them
Stop-WebAppPool $pool -ErrorAction SilentlyContinue
Wait-Pool $pool 'Stopped'
if (Test-Path "$Root\previous") { Remove-Item "$Root\previous" -Recurse -Force }
Copy-Apps $Root "$Root\previous"
Set-Content "$Root\previous\RELEASE" -Value ("snapshot before {0} at {1}" -f $ReleaseId, (Get-Date -Format 's'))
Copy-Apps $releaseDir $Root
Start-WebAppPool $pool
Wait-Pool $pool 'Started'
Log "Switched live folders to $ReleaseId (snapshot of the previous files in $Root\previous)"

# 3. health check, automatic rollback
if (Test-Health $HealthTimeoutSeconds) {
    Add-Content "$Root\data\logs\releases.log" ("{0} OK {1}" -f (Get-Date -Format 's'), $ReleaseId)
    Log "Deploy $ReleaseId healthy"
} else {
    Log "Health check FAILED for $ReleaseId, restoring the snapshot"
    Stop-WebAppPool $pool -ErrorAction SilentlyContinue; Wait-Pool $pool 'Stopped'
    Copy-Apps "$Root\previous" $Root
    Start-WebAppPool $pool; Wait-Pool $pool 'Started'
    if (Test-Health 60) {
        Add-Content "$Root\data\logs\releases.log" ("{0} ROLLED-BACK {1}" -f (Get-Date -Format 's'), $ReleaseId)
        Log 'Rollback complete: the previous files are healthy again. The database upgrade was NOT undone; restore the backup you took by hand before upgrading.'
    } else {
        Add-Content "$Root\data\logs\releases.log" ("{0} ROLLBACK-UNHEALTHY {1}" -f (Get-Date -Format 's'), $ReleaseId)
        Log 'ERROR: the previous files are also unhealthy after the rollback. A non-additive schema change may be the cause; restore the backup you took by hand before upgrading.'
    }
    exit 1
}

# 4. keep the newest releases
Get-ChildItem "$Root\releases" -Directory | Sort-Object CreationTime -Descending | Select-Object -Skip $KeepReleases |
    Where-Object { $_.Name -ne '0-initial' } |
    ForEach-Object { Log "Removing old release $($_.Name)"; Remove-Junction "$($_.FullName)\api\wwwroot\uploads"; Remove-Junction "$($_.FullName)\api\logs"; Remove-Item $_.FullName -Recurse -Force }
exit 0
