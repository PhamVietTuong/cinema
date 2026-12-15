<#
.SYNOPSIS
  Manual rollback: point `current` at an older release. No database change is undone.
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
Stop-WebAppPool 'cinema-api' -ErrorAction SilentlyContinue
Start-Sleep -Seconds 3
cmd /c rmdir "$Root\current" | Out-Null
cmd /c mklink /J "$Root\current" "$target" | Out-Null
Start-WebAppPool 'cinema-api'
Add-Content "$Root\data\logs\releases.log" ("{0} MANUAL-ROLLBACK {1}" -f (Get-Date -Format 's'), $ReleaseId)
Write-Host "Rolled back to $ReleaseId. Check http://127.0.0.1/health/ready"
