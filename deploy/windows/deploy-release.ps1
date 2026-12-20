<#
.SYNOPSIS
  Installs one release on the server: DB upgrade, in-place file switch, health check, automatic rollback.

.DESCRIPTION
  Called over SSH by .github/workflows/deploy.yml, or by hand:
      powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\deploy-release.ps1 -ReleaseZip C:\cinema\incoming\r42-abc1234.zip -ReleaseId r42-abc1234

  The zip holds api\, web\user\, web\admin\, web\staff\, sql\upgrade_db.sql and deploy\ (this script, rollback.ps1).
  Server layout (the IIS sites point at the live folders, they never move):
      C:\cinema\api          live API   (IIS site cinema-api)
      C:\cinema\web\user|admin|staff   live web apps (IIS site cinema-web and its /admin, /staff applications)
      C:\cinema\releases\<id>  the extracted release, newest 2 kept (and the 2 newest database backups)
      C:\cinema\previous       snapshot of the live files taken just before the switch (what a rollback restores)
  Order: extract -> backup + upgrade_db.sql (idempotent, aborts the deploy on error) -> stop pool -> snapshot live to
  `previous` -> mirror the release into the live folders -> start pool -> health check. If the health check fails the
  snapshot is restored and the script exits 1.

  Never overwritten by a deploy (they belong to the server, not to the release): api\appsettings.Staging.json (and
  Development/Production), api\web.config, api\logs, any folder named `uploads`.
  The database connection string is read from api\appsettings.Staging.json (ConnectionStrings:CinemaDatabase), or from
  the ConnectionStrings__CinemaDatabase environment variable of the app pool when the file does not have it.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ReleaseZip,
    [Parameter(Mandatory = $true)][string]$ReleaseId,
    [string]$Root = 'C:\cinema',
    [int]$KeepReleases = 2, [int]$KeepBackups = 2,
    # Off by default: the database is upgraded by hand (see README). With the switch the script backs up and runs upgrade_db.sql first.
    [switch]$UpgradeDatabase,
    [int]$HealthTimeoutSeconds = 90
)
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration

$apps = @('api', 'web\user', 'web\admin', 'web\staff')
# Files and folders the release must not overwrite (and a mirror must not delete) in the live api folder.
$keepFiles = @('appsettings.Staging.json', 'appsettings.Development.json', 'appsettings.Production.json')

function Log($m) { $line = "{0} {1}" -f (Get-Date -Format 's'), $m; Write-Host $line; Add-Content -Path "$Root\data\logs\deploy.log" -Value $line }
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
function Get-ConnectionString {
    $file = "$Root\api\appsettings.Staging.json"
    if (Test-Path $file) {
        $json = Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($json.ConnectionStrings -and $json.ConnectionStrings.CinemaDatabase) { return [string]$json.ConnectionStrings.CinemaDatabase }
    }
    $v = Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter "system.applicationHost/applicationPools/add[@name='cinema-api']/environmentVariables/add[@name='ConnectionStrings__CinemaDatabase']" -Name value
    if ($v) { return $v.ToString() }
    throw 'No connection string: put ConnectionStrings:CinemaDatabase in C:\cinema\api\appsettings.Staging.json'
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
    foreach ($j in "$releaseDir\api\wwwroot\uploads", "$releaseDir\api\logs") { if (Test-Path $j) { cmd /c rmdir "$j" | Out-Null } }
    Remove-Item $releaseDir -Recurse -Force
}
Expand-Archive -Path $ReleaseZip -DestinationPath $releaseDir -Force
foreach ($d in 'api', 'web\user', 'web\admin', 'web\staff', 'sql') {
    if (-not (Test-Path "$releaseDir\$d")) { throw "Release is missing the folder $d" }
}

# 2. database backup, then upgrade (idempotent), only with -UpgradeDatabase. A failure of the upgrade stops the deploy before anything is switched.
if ($UpgradeDatabase) {
$connStr = Get-ConnectionString
try {
    New-Item -ItemType Directory -Force "$Root\backups" | Out-Null
    $bak = "$Root\backups\Cinema-$ReleaseId.bak"
    $bc = New-Object System.Data.SqlClient.SqlConnection $connStr
    $bc.Open()
    $bcmd = $bc.CreateCommand(); $bcmd.CommandTimeout = 1200
    $bcmd.CommandText = "BACKUP DATABASE [Cinema] TO DISK = N'$bak' WITH INIT"
    [void]$bcmd.ExecuteNonQuery(); $bc.Close()
    Log "Database backup written to $bak"
    Get-ChildItem "$Root\backups" -Filter 'Cinema-*.bak' | Sort-Object CreationTime -Descending | Select-Object -Skip $KeepBackups | Remove-Item -Force
} catch { Log "WARNING: database backup failed ($($_.Exception.Message)); continuing" }
$sqlText = [System.IO.File]::ReadAllText("$releaseDir\sql\upgrade_db.sql", [System.Text.Encoding]::UTF8)
$batches = [regex]::Split($sqlText, '^\s*GO\s*$', [System.Text.RegularExpressions.RegexOptions]'Multiline,IgnoreCase')
$conn = New-Object System.Data.SqlClient.SqlConnection $connStr
$conn.Open()
try {
    foreach ($b in $batches) {
        if ([string]::IsNullOrWhiteSpace($b)) { continue }
        $cmd = $conn.CreateCommand(); $cmd.CommandTimeout = 1200; $cmd.CommandText = $b; [void]$cmd.ExecuteNonQuery()
    }
} finally { $conn.Close() }
Log 'upgrade_db.sql applied'
} else {
    Log 'Database NOT touched (no -UpgradeDatabase): run upgrade_db.sql by hand if this release changes the schema.'
}

# 3. switch: snapshot the live files, then mirror the release over them
Stop-WebAppPool $pool -ErrorAction SilentlyContinue
Wait-Pool $pool 'Stopped'
if (Test-Path "$Root\previous") { Remove-Item "$Root\previous" -Recurse -Force }
Copy-Apps $Root "$Root\previous"
Set-Content "$Root\previous\RELEASE" -Value ("snapshot before {0} at {1}" -f $ReleaseId, (Get-Date -Format 's'))
Copy-Apps $releaseDir $Root
Start-WebAppPool $pool
Wait-Pool $pool 'Started'
Log "Switched live folders to $ReleaseId (snapshot of the previous files in $Root\previous)"

# 4. health check, automatic rollback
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
        Log 'Rollback complete: the previous files are healthy again. The database upgrade was NOT undone; a backup of the state before it is in C:\cinema\backups.'
    } else {
        Add-Content "$Root\data\logs\releases.log" ("{0} ROLLBACK-UNHEALTHY {1}" -f (Get-Date -Format 's'), $ReleaseId)
        Log 'ERROR: the previous files are also unhealthy after the rollback. A non-additive schema change may be the cause; restore the newest .bak from C:\cinema\backups.'
    }
    exit 1
}

# 5. keep the newest releases
Get-ChildItem "$Root\releases" -Directory | Sort-Object CreationTime -Descending | Select-Object -Skip $KeepReleases |
    Where-Object { $_.Name -ne '0-initial' } |
    ForEach-Object { Log "Removing old release $($_.Name)"; cmd /c rmdir "$($_.FullName)\api\wwwroot\uploads" 2>$null; cmd /c rmdir "$($_.FullName)\api\logs" 2>$null; Remove-Item $_.FullName -Recurse -Force }
Remove-Item $ReleaseZip -Force -ErrorAction SilentlyContinue
exit 0
