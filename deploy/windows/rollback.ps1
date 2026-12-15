<#
.SYNOPSIS
  Manual rollback: point `current` at an older release and check that it is healthy. No database change is undone.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\rollback.ps1            # list releases
  powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\rollback.ps1 -ReleaseId r41-9f3c2ab
#>
[CmdletBinding()]
param([string]$ReleaseId, [string]$Root = 'C:\cinema')
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration
$live = (Get-Item "$Root\current" -Force).Target
if (-not $ReleaseId) {
    Write-Host "Live: $live"
    Get-ChildItem "$Root\releases" -Directory | Sort-Object CreationTime -Descending | ForEach-Object { '{0}  {1}' -f $_.CreationTime.ToString('s'), $_.Name }
    return
}
$target = "$Root\releases\$ReleaseId"
if (-not (Test-Path $target)) { throw "No such release: $ReleaseId" }

function Wait-Pool([string]$name, [string]$state) {
    for ($i = 0; $i -lt 30; $i++) { if ((Get-WebAppPoolState $name).Value -eq $state) { return }; Start-Sleep -Seconds 1 }
    throw "App pool $name did not reach state $state"
}
Stop-WebAppPool 'cinema-api' -ErrorAction SilentlyContinue
Wait-Pool 'cinema-api' 'Stopped'
cmd /c rmdir "$Root\current" | Out-Null
cmd /c mklink /J "$Root\current" "$target" | Out-Null
if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$Root\current")) {
    # Put the previous link back so the site is not left without a live release.
    cmd /c mklink /J "$Root\current" "$live" | Out-Null
    Start-WebAppPool 'cinema-api'
    throw "Could not switch to $ReleaseId; the previous release was restored."
}
Start-WebAppPool 'cinema-api'
Wait-Pool 'cinema-api' 'Started'

$healthy = $false
for ($i = 0; $i -lt 20 -and -not $healthy; $i++) {
    try { $healthy = (Invoke-WebRequest -Uri 'http://127.0.0.1:5102/health/ready' -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { Start-Sleep -Seconds 3 }
}
Add-Content "$Root\data\logs\releases.log" ("{0} MANUAL-ROLLBACK {1} healthy={2}" -f (Get-Date -Format 's'), $ReleaseId, $healthy)
if ($healthy) { Write-Host "Rolled back to $ReleaseId and /health/ready answers 200." } else { throw "Rolled back to $ReleaseId but /health/ready does not answer 200: check C:\cinema\data\logs." }
