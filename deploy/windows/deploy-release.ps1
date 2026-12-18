<#
.SYNOPSIS
  Installs one release on the server: DB upgrade, folder switch, health check, automatic rollback.

.DESCRIPTION
  Called over SSH by .github/workflows/deploy.yml, or by hand:
      powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\deploy-release.ps1 -ReleaseZip C:\cinema\incoming\r42-abc1234.zip -ReleaseId r42-abc1234

  The zip holds api\, web\user\, web\admin\, web\staff\, sql\upgrade_db.sql and deploy\ (this script, rollback.ps1).
  Order: extract -> upgrade_db.sql (idempotent, aborts the deploy on error) -> stop pool -> switch `current` junction
  -> start pool -> health check. If the health check fails, the previous release is restored and the script exits 1.
  Uploads and logs live in C:\cinema\data and are linked into each release, so a release never owns user data.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ReleaseZip,
    [Parameter(Mandatory = $true)][string]$ReleaseId,
    [string]$Root = 'C:\cinema',
    [int]$KeepReleases = 5,
    [int]$HealthTimeoutSeconds = 90
)
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration

function Log($m) { $line = "{0} {1}" -f (Get-Date -Format 's'), $m; Write-Host $line; Add-Content -Path "$Root\data\logs\deploy.log" -Value $line }
function Get-Junction([string]$path) { (Get-Item $path -Force).Target }
function Set-Junction([string]$link, [string]$target) {
    if (Test-Path $link) { cmd /c rmdir "$link" | Out-Null }
    cmd /c mklink /J "$link" "$target" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "mklink failed for $link" }
}
function Wait-Pool([string]$name, [string]$state) {
    for ($i = 0; $i -lt 30; $i++) { if ((Get-WebAppPoolState $name).Value -eq $state) { return }; Start-Sleep -Seconds 1 }
    throw "App pool $name did not reach state $state"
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

New-Item -ItemType Directory -Force "$Root\data\logs", "$Root\data\uploads" | Out-Null
$releaseDir = "$Root\releases\$ReleaseId"
$pool = 'cinema-api'
Log "Deploy $ReleaseId started"

# 1. extract
if (Test-Path $releaseDir) {
    # A re-run of the same release id: detach the data junctions first, or the recursive delete could empty the shared uploads and logs.
    foreach ($j in "$releaseDir\api\wwwroot\uploads", "$releaseDir\api\logs") { if (Test-Path $j) { cmd /c rmdir "$j" | Out-Null } }
    Remove-Item $releaseDir -Recurse -Force
}
Expand-Archive -Path $ReleaseZip -DestinationPath $releaseDir -Force
foreach ($d in 'api', 'web\user', 'web\admin', 'web\staff', 'sql') {
    if (-not (Test-Path "$releaseDir\$d")) { throw "Release is missing the folder $d" }
}

# 2. link persistent data into the release
$uploads = "$releaseDir\api\wwwroot\uploads"
if (Test-Path $uploads) { Get-ChildItem $uploads -Force | Copy-Item -Destination "$Root\data\uploads" -Recurse -Force -ErrorAction SilentlyContinue; Remove-Item $uploads -Recurse -Force }
New-Item -ItemType Directory -Force "$releaseDir\api\wwwroot" | Out-Null
cmd /c mklink /J "$uploads" "$Root\data\uploads" | Out-Null
if (Test-Path "$releaseDir\api\logs") { Remove-Item "$releaseDir\api\logs" -Recurse -Force }
cmd /c mklink /J "$releaseDir\api\logs" "$Root\data\logs" | Out-Null

# 3. database backup, then upgrade (idempotent). A failure of the upgrade stops the deploy before anything is switched.
$connStr = (Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter "system.applicationHost/applicationPools/add[@name='$pool']/environmentVariables/add[@name='ConnectionStrings__CinemaDatabase']" -Name value).ToString()
try {
    New-Item -ItemType Directory -Force "$Root\backups" | Out-Null
    $bak = "$Root\backups\Cinema-$ReleaseId.bak"
    $bc = New-Object System.Data.SqlClient.SqlConnection $connStr
    $bc.Open()
    $bcmd = $bc.CreateCommand(); $bcmd.CommandTimeout = 1200
    $bcmd.CommandText = "BACKUP DATABASE [Cinema] TO DISK = N'$bak' WITH INIT"
    [void]$bcmd.ExecuteNonQuery(); $bc.Close()
    Log "Database backup written to $bak"
    Get-ChildItem "$Root\backups" -Filter 'Cinema-*.bak' | Sort-Object CreationTime -Descending | Select-Object -Skip 5 | Remove-Item -Force
} catch { Log "WARNING: database backup failed ($($_.Exception.Message)); continuing" }
$sqlText = [System.IO.File]::ReadAllText("$releaseDir\sql\upgrade_db.sql", [System.Text.Encoding]::UTF8)
$batches = [regex]::Split($sqlText, '^\s*GO\s*$', [System.Text.RegularExpressions.RegexOptions]'Multiline,IgnoreCase')
$conn = New-Object System.Data.SqlClient.SqlConnection ($connStr -replace 'MultipleActiveResultSets=true', 'MultipleActiveResultSets=true')
$conn.Open()
try {
    foreach ($b in $batches) {
        if ([string]::IsNullOrWhiteSpace($b)) { continue }
        $cmd = $conn.CreateCommand(); $cmd.CommandTimeout = 1200; $cmd.CommandText = $b; [void]$cmd.ExecuteNonQuery()
    }
} finally { $conn.Close() }
Log 'upgrade_db.sql applied'

# 4. switch
$previous = Get-Junction "$Root\current"
Stop-WebAppPool $pool -ErrorAction SilentlyContinue
Wait-Pool $pool 'Stopped'
Set-Junction "$Root\current" $releaseDir
Start-WebAppPool $pool
Wait-Pool $pool 'Started'
Log "Switched current -> $releaseDir (previous: $previous)"

# 5. health check, automatic rollback
if (Test-Health $HealthTimeoutSeconds) {
    Add-Content "$Root\data\logs\releases.log" ("{0} OK {1}" -f (Get-Date -Format 's'), $ReleaseId)
    Log "Deploy $ReleaseId healthy"
} else {
    Log "Health check FAILED for $ReleaseId, rolling back to $previous"
    Stop-WebAppPool $pool -ErrorAction SilentlyContinue; Wait-Pool $pool 'Stopped'
    Set-Junction "$Root\current" $previous
    Start-WebAppPool $pool; Wait-Pool $pool 'Started'
    if (Test-Health 60) {
        Add-Content "$Root\data\logs\releases.log" ("{0} ROLLED-BACK {1}" -f (Get-Date -Format 's'), $ReleaseId)
        Log 'Rollback complete: the previous release is healthy again. The database upgrade was NOT undone; a backup of the state before it is in C:\cinema\backups.'
    } else {
        Add-Content "$Root\data\logs\releases.log" ("{0} ROLLBACK-UNHEALTHY {1}" -f (Get-Date -Format 's'), $ReleaseId)
        Log 'ERROR: the previous release is also unhealthy after the rollback. A non-additive schema change may be the cause; restore the newest .bak from C:\cinema\backups.'
    }
    exit 1
}

# 6. keep the newest releases (never delete the live or the previous one)
$live = Get-Junction "$Root\current"
Get-ChildItem "$Root\releases" -Directory | Sort-Object CreationTime -Descending | Select-Object -Skip $KeepReleases |
    Where-Object { $_.FullName -ne $live -and $_.FullName -ne $previous -and $_.Name -ne '0-initial' } |
    ForEach-Object { Log "Removing old release $($_.Name)"; cmd /c rmdir "$($_.FullName)\api\wwwroot\uploads" 2>$null; cmd /c rmdir "$($_.FullName)\api\logs" 2>$null; Remove-Item $_.FullName -Recurse -Force }
Remove-Item $ReleaseZip -Force -ErrorAction SilentlyContinue
exit 0
