<#
.SYNOPSIS
  Manual rollback: put older files back into the live folders and check that the site is healthy. No database change is undone.
.DESCRIPTION
  Sources: C:\cinema\previous (the snapshot taken just before the last deploy) or C:\cinema\releases\<id> (the 2 newest releases).
  Never touches api\appsettings.Staging.json, api\web.config, api\logs or any `uploads` folder.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\rollback.ps1                      # list what can be restored
  powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\rollback.ps1 -Previous            # restore the pre-deploy snapshot
  powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\rollback.ps1 -ReleaseId r41-9f3c2ab
#>
[CmdletBinding()]
param([string]$ReleaseId, [switch]$Previous, [string]$Root = 'C:\cinema')
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration

if (-not $ReleaseId -and -not $Previous) {
    Write-Host "Snapshot before the last deploy: $(if (Test-Path "$Root\previous\RELEASE") { Get-Content "$Root\previous\RELEASE" } else { 'none' })"
    Write-Host 'Releases:'
    Get-ChildItem "$Root\releases" -Directory | Sort-Object CreationTime -Descending | ForEach-Object { '  {0}  {1}' -f $_.CreationTime.ToString('s'), $_.Name }
    return
}
$source = if ($Previous) { "$Root\previous" } else { "$Root\releases\$ReleaseId" }
if (-not (Test-Path $source)) { throw "Nothing to restore from: $source" }
$label = if ($Previous) { 'previous' } else { $ReleaseId }

$apps = @('api', 'web\user', 'web\admin', 'web\staff')
$keepFiles = @('appsettings.Staging.json', 'appsettings.Development.json', 'appsettings.Production.json')
function Wait-Pool([string]$name, [string]$state) {
    for ($i = 0; $i -lt 30; $i++) { if ((Get-WebAppPoolState $name).Value -eq $state) { return }; Start-Sleep -Seconds 1 }
    throw "App pool $name did not reach state $state"
}

Stop-WebAppPool 'cinema-api' -ErrorAction SilentlyContinue
Wait-Pool 'cinema-api' 'Stopped'
foreach ($a in $apps) {
    $rc = @("$source\$a", "$Root\$a", '/MIR', '/XD', 'uploads', 'logs', '/R:2', '/W:2', '/NFL', '/NDL', '/NJH', '/NJS', '/NP')
    if ($a -eq 'api') { $rc += @('/XF') + $keepFiles + 'web.config' }
    robocopy @rc | Out-Null
    if ($LASTEXITCODE -ge 8) { Start-WebAppPool 'cinema-api'; throw "robocopy failed for $a (exit $LASTEXITCODE)" }
}
$global:LASTEXITCODE = 0
Start-WebAppPool 'cinema-api'
Wait-Pool 'cinema-api' 'Started'

$healthy = $false
for ($i = 0; $i -lt 20 -and -not $healthy; $i++) {
    try { $healthy = (Invoke-WebRequest -Uri 'http://127.0.0.1:5102/health/ready' -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { Start-Sleep -Seconds 3 }
}
New-Item -ItemType Directory -Force "$Root\data\logs" | Out-Null
Add-Content "$Root\data\logs\releases.log" ("{0} MANUAL-ROLLBACK {1} healthy={2}" -f (Get-Date -Format 's'), $label, $healthy)
if ($healthy) { Write-Host "Restored $label and /health/ready answers 200." } else { throw "Restored $label but /health/ready does not answer 200: check C:\cinema\data\logs." }
