<#
.SYNOPSIS
  One-time preparation of a Windows 10 or Windows Server (2019/2022) machine to host the Cinema stack without Docker.

.DESCRIPTION
  Run once, in an elevated PowerShell on the server:
      powershell -ExecutionPolicy Bypass -File .\setup-server.ps1 -PublicHost cinema-ute.ap.vn

  What it does (each step is safe to re-run):
    1. Sets the Windows time zone to SE Asia Standard Time (the API compares showtimes with DateTime.Now).
    2. Installs IIS with WebSockets, then URL Rewrite, ARR and the ASP.NET Core 9 Hosting Bundle.
    3. Installs SQL Server Express unless instance SQLEXPRESS exists (loopback only), creates the Cinema database and a dedicated login,
       and runs create_db.sql, upgrade_db.sql, insert_db.sql ONLY when the database has no schema.
    4. Creates C:\cinema\{releases,data\uploads,data\logs}, two IIS sites and the API app pool with its settings
       (secrets are stored on the app pool, never in the repository).
    5. Installs the OpenSSH server so GitHub Actions can deliver a release, and opens ports 80, 443 and 22.
    6. Downloads win-acme for Let's Encrypt HTTPS (when PublicHost is a domain, not an IP).

  Secrets are generated here (JWT signing key, database password) or passed as parameters. Nothing is written to
  the repository. The generated values are printed once and saved to C:\cinema\secrets-DO-NOT-COMMIT.txt
  (readable by Administrators only); move them to a password manager and delete the file.

  NOT tested on a real server yet: run it on the purchased machine and read the output of every step.
#>
[CmdletBinding()]
param(
    # Public IP or DNS name that browsers use. Goes into AllowedOrigins.
    [Parameter(Mandatory = $true)][string]$PublicHost,
    # Folder holding create_db.sql, upgrade_db.sql, insert_db.sql (copy cinemabe\sql to the server first).
    [string]$SqlScriptsPath = 'C:\cinema\sql',
    [string]$Root = 'C:\cinema',
    # Optional: VNPay sandbox/production credentials. Leave empty to keep the gateway unconfigured.
    [string]$VnPayTmnCode = '',
    [string]$VnPayHashSecret = '',
    # Optional SMTP (e-mail). Leave Host empty to keep the dev log sender.
    [string]$SmtpHost = '', [int]$SmtpPort = 587, [string]$SmtpUser = '', [string]$SmtpPassword = '', [string]$SmtpFrom = '',
    # Turns the unsigned Sandbox payment gateway on. Only for a user study / demo server, never for real money.
    [switch]$EnableSandboxPayments,
    # SQL Server Express web installer. This Microsoft link points to the CURRENT Express release (SQL Server 2025 on 2026-12-15).
    # The code base is developed and tested on SQL Server 2022: for the same engine, install SQL Server 2022 Express yourself
    # (instance name SQLEXPRESS, mixed mode) before running this script, and the install step is skipped.
    [string]$SqlInstallerUrl = 'https://go.microsoft.com/fwlink/?linkid=2216019'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Step($text) { Write-Host "`n=== $text" -ForegroundColor Cyan }
function New-Secret([int]$bytes) {
    $b = New-Object byte[] $bytes
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    return [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', 'A').Replace('/', 'b')
}
function Download($url, $target) {
    Write-Host "Downloading $url"
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $url -OutFile $target -UseBasicParsing
}

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script in an elevated (Administrator) PowerShell.'
}

$tmp = Join-Path $env:TEMP 'cinema-setup'
New-Item -ItemType Directory -Force $tmp, $Root, "$Root\releases", "$Root\data\uploads", "$Root\data\logs" | Out-Null

# ---------------------------------------------------------------- 1. time zone
Step '1/6 Time zone'
tzutil /s 'SE Asia Standard Time'
Write-Host ("Time zone is now: " + (tzutil /g))

# ---------------------------------------------------------------- 2. IIS + modules
Step '2/6 IIS, URL Rewrite, ARR, ASP.NET Core 9 Hosting Bundle'
$isServer = (Get-CimInstance Win32_OperatingSystem).ProductType -ne 1
if ($isServer) {
    $features = 'Web-Server', 'Web-WebSockets', 'Web-Static-Content', 'Web-Default-Doc', 'Web-Http-Errors', 'Web-Http-Logging', 'Web-Filtering', 'Web-Stat-Compression', 'Web-Dyn-Compression', 'Web-Mgmt-Console'
    Install-WindowsFeature -Name $features | Out-Null
} else {
    $features = 'IIS-WebServer', 'IIS-WebSockets', 'IIS-StaticContent', 'IIS-DefaultDocument', 'IIS-HttpErrors', 'IIS-HttpLogging', 'IIS-RequestFiltering', 'IIS-HttpCompressionStatic', 'IIS-HttpCompressionDynamic', 'IIS-ManagementConsole'
    Enable-WindowsOptionalFeature -Online -FeatureName $features -All -NoRestart | Out-Null
    Write-Host 'Windows 10 detected: IIS has a 10 concurrent connection limit (fine for demo/user study).'
}

$rewriteMsi = Join-Path $tmp 'rewrite.msi'
if (-not (Test-Path 'C:\Windows\System32\inetsrv\rewrite.dll')) {
    Download 'https://download.microsoft.com/download/1/2/8/128E2E22-C1B9-44A4-BE2A-5859ED1D4592/rewrite_amd64_en-US.msi' $rewriteMsi
    Start-Process msiexec.exe -ArgumentList "/i `"$rewriteMsi`" /qn /norestart" -Wait
}
$arrMsi = Join-Path $tmp 'arr.msi'
if (-not (Test-Path "$env:ProgramFiles\IIS\Application Request Routing")) {
    Download 'https://download.microsoft.com/download/E/9/8/E9849D6A-020E-47E4-9FD0-A023E99B54EB/requestRouter_amd64.msi' $arrMsi
    Start-Process msiexec.exe -ArgumentList "/i `"$arrMsi`" /qn /norestart" -Wait
}
if (-not (Get-ChildItem "$env:ProgramFiles\dotnet\shared\Microsoft.AspNetCore.App" -ErrorAction SilentlyContinue | Where-Object Name -like '9.*')) {
    $bundle = Join-Path $tmp 'dotnet-hosting-9.exe'
    Download 'https://aka.ms/dotnet/9.0/dotnet-hosting-win.exe' $bundle
    Start-Process $bundle -ArgumentList '/install /quiet /norestart' -Wait
}
iisreset /restart | Out-Null
Import-Module WebAdministration

# Turn on the ARR reverse proxy (server-wide switch).
& "$env:windir\system32\inetsrv\appcmd.exe" set config -section:system.webServer/proxy /enabled:true /commit:apphost | Out-Null

# ---------------------------------------------------------------- 3. SQL Server Express
Step '3/6 SQL Server Express'
$sa = $null
$appDbPassword = New-Secret 18
$svc = Get-Service -Name 'MSSQL$SQLEXPRESS' -ErrorAction SilentlyContinue
if (-not $svc) {
    $sa = New-Secret 18
    $ssei = Join-Path $tmp 'SQL2022-SSEI-Expr.exe'
    Download $SqlInstallerUrl $ssei
    $media = Join-Path $tmp 'sqlmedia'
    Start-Process $ssei -ArgumentList "/ACTION=Download /MEDIAPATH=`"$media`" /MEDIATYPE=Core /QUIET" -Wait
    $setup = Get-ChildItem $media -Filter 'SQLEXPR_x64_ENU.exe' -Recurse | Select-Object -First 1
    if (-not $setup) { throw 'SQL Server Express media was not downloaded.' }
    $extract = Join-Path $tmp 'sqlextract'
    Start-Process $setup.FullName -ArgumentList "/X:`"$extract`" /Q" -Wait
    Start-Process (Join-Path $extract 'setup.exe') -Wait -ArgumentList @(
        '/Q', '/ACTION=Install', '/IACCEPTSQLLICENSETERMS', '/FEATURES=SQLENGINE', '/INSTANCENAME=SQLEXPRESS',
        '/SECURITYMODE=SQL', "/SAPWD=`"$sa`"", '/SQLSYSADMINACCOUNTS="BUILTIN\Administrators"',
        '/TCPENABLED=1', '/UPDATEENABLED=0')
    $svc = Get-Service -Name 'MSSQL$SQLEXPRESS'
}
if ($svc.Status -ne 'Running') { Start-Service $svc }
if (-not $sa) {
    Write-Host 'SQL Server already installed: skipping the install. Using Windows authentication for administration.'
}

# SQL Server listens on TCP only for this machine (no firewall rule is opened for 1433).
function Invoke-Sql([string]$connectionString, [string]$text) {
    $conn = New-Object System.Data.SqlClient.SqlConnection $connectionString
    $conn.Open()
    try {
        $cmd = $conn.CreateCommand(); $cmd.CommandTimeout = 600; $cmd.CommandText = $text
        $r = $cmd.ExecuteScalar()
        return $r
    } finally { $conn.Close() }
}
function Invoke-SqlFile([string]$connectionString, [string]$path) {
    # Runs a script that uses GO batch separators. Read as UTF-8 so Vietnamese N'...' literals survive.
    $text = [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8)
    $batches = [regex]::Split($text, '^\s*GO\s*$', [System.Text.RegularExpressions.RegexOptions]'Multiline,IgnoreCase')
    $conn = New-Object System.Data.SqlClient.SqlConnection $connectionString
    $conn.Open()
    try {
        $n = 0
        foreach ($b in $batches) {
            if ([string]::IsNullOrWhiteSpace($b)) { continue }
            $n++
            $cmd = $conn.CreateCommand(); $cmd.CommandTimeout = 1200; $cmd.CommandText = $b
            [void]$cmd.ExecuteNonQuery()
        }
        Write-Host ("  {0}: {1} batches" -f (Split-Path $path -Leaf), $n)
    } finally { $conn.Close() }
}

$admin = 'Server=localhost\SQLEXPRESS;Integrated Security=true;TrustServerCertificate=true;'
[void](Invoke-Sql $admin "IF DB_ID('Cinema') IS NULL CREATE DATABASE [Cinema];")
$hasLogin = Invoke-Sql $admin "SELECT COUNT(*) FROM sys.server_principals WHERE name = 'cinema_app'"
if ([int]$hasLogin -eq 0) {
    [void](Invoke-Sql $admin "CREATE LOGIN [cinema_app] WITH PASSWORD = N'$appDbPassword', CHECK_POLICY = OFF;")
    [void](Invoke-Sql 'Server=localhost\SQLEXPRESS;Database=Cinema;Integrated Security=true;TrustServerCertificate=true;' "CREATE USER [cinema_app] FOR LOGIN [cinema_app]; ALTER ROLE db_owner ADD MEMBER [cinema_app];")
} else {
    Write-Host 'Login cinema_app already exists: its password is unchanged, so the connection string below is only valid on the first run.'
    $appDbPassword = '<keep the existing password>'
}

$cinemaDb = 'Server=localhost\SQLEXPRESS;Database=Cinema;Integrated Security=true;TrustServerCertificate=true;'
$hasSchema = [int](Invoke-Sql $cinemaDb "SELECT CASE WHEN OBJECT_ID('dbo.AgeRestriction','U') IS NULL THEN 0 ELSE 1 END")
$hasMarker = [int](Invoke-Sql $cinemaDb "SELECT CASE WHEN OBJECT_ID('dbo.__DbInit','U') IS NULL THEN 0 ELSE 1 END")
if (-not (Test-Path (Join-Path $SqlScriptsPath 'create_db.sql'))) {
    throw "Copy cinemabe\sql to $SqlScriptsPath first (create_db.sql, upgrade_db.sql, insert_db.sql)."
}
# create_db.sql DROPS tables, so it only runs on a database with neither marker nor schema (same rule as the old docker-compose db-init).
if ($hasMarker -eq 0 -and $hasSchema -eq 0) {
    Write-Host 'Fresh database: create, upgrade, seed'
    foreach ($f in 'create_db', 'upgrade_db', 'insert_db') { Invoke-SqlFile $cinemaDb (Join-Path $SqlScriptsPath "$f.sql") }
    [void](Invoke-Sql $cinemaDb "IF OBJECT_ID('dbo.__DbInit','U') IS NULL CREATE TABLE dbo.__DbInit (Id int NOT NULL PRIMARY KEY, CompletedAt datetime NOT NULL DEFAULT GETDATE()); IF NOT EXISTS (SELECT 1 FROM dbo.__DbInit) INSERT dbo.__DbInit (Id) VALUES (1);")
} else {
    Write-Host 'Schema or marker present: applying upgrade_db.sql only (idempotent)'
    Invoke-SqlFile $cinemaDb (Join-Path $SqlScriptsPath 'upgrade_db.sql')
}

# ---------------------------------------------------------------- 4. IIS sites
Step '4/6 IIS sites and app pool'
$poolName = 'cinema-api'
if (-not (Test-Path "IIS:\AppPools\$poolName")) { New-WebAppPool $poolName | Out-Null }
Set-ItemProperty "IIS:\AppPools\$poolName" -Name managedRuntimeVersion -Value ''     # No Managed Code
Set-ItemProperty "IIS:\AppPools\$poolName" -Name startMode -Value 'AlwaysRunning'
Set-ItemProperty "IIS:\AppPools\$poolName" -Name processModel.idleTimeout -Value ([TimeSpan]::Zero)

$connectionString = "Server=localhost\SQLEXPRESS;Database=Cinema;User ID=cinema_app;Password=$appDbPassword;TrustServerCertificate=True;MultipleActiveResultSets=true"
$jwt = New-Secret 48
$appcmd = "$env:windir\system32\inetsrv\appcmd.exe"
$isDomain = $PublicHost -match '[a-zA-Z]'
$scheme = if ($isDomain) { 'https' } else { 'http' }
$envVars = [ordered]@{
    'ASPNETCORE_ENVIRONMENT'              = 'Production'
    'ConnectionStrings__CinemaDatabase'   = $connectionString
    'JWT__Secret'                         = $jwt
    'AllowedOrigins__0'                   = "$scheme`://$PublicHost"
    # Base URL of the CinemaUser app: the verify-email / reset-password links in e-mails are built from it.
    'App__PublicUrl'                      = "$scheme`://$PublicHost"
    # Behind the ARR proxy every request comes from 127.0.0.1: trust the loopback proxy's X-Forwarded-For so rate limiting
    # and the VNPay client address see the real visitor.
    'ASPNETCORE_FORWARDEDHEADERS_ENABLED' = 'true'
}
# Only touch the Sandbox switch when asked, so a plain re-run does not switch it off on a demo server.
if ($EnableSandboxPayments) { $envVars['Payments__EnableSandbox'] = 'true' }
elseif (-not (Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter "system.applicationHost/applicationPools/add[@name='$poolName']/environmentVariables/add[@name='Payments__EnableSandbox']" -Name value -ErrorAction SilentlyContinue)) { $envVars['Payments__EnableSandbox'] = 'false' }
if ($VnPayTmnCode)    { $envVars['Payments__Provider'] = 'VnPay'; $envVars['Payments__VnPay__TmnCode'] = $VnPayTmnCode; $envVars['Payments__VnPay__HashSecret'] = $VnPayHashSecret }
if ($SmtpHost)        { $envVars['Smtp__Host'] = $SmtpHost; $envVars['Smtp__Port'] = "$SmtpPort"; $envVars['Smtp__User'] = $SmtpUser; $envVars['Smtp__Password'] = $SmtpPassword; $envVars['Smtp__From'] = $SmtpFrom }
if ($appDbPassword -like '<keep*') {
    Write-Host 'Skipping the connection-string and JWT settings: re-run with a new database password if they need to change.' -ForegroundColor Yellow
    $envVars.Remove('ConnectionStrings__CinemaDatabase'); $envVars.Remove('JWT__Secret')
}
$envFilter = "system.applicationHost/applicationPools/add[@name='$poolName']/environmentVariables"
foreach ($k in $envVars.Keys) {
    # Remove then add, so a re-run updates the value. WebAdministration avoids appcmd quoting problems with ';' and '=' in values.
    Remove-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter $envFilter -Name '.' -AtElement @{ name = $k } -ErrorAction SilentlyContinue
    Add-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter $envFilter -Name '.' -Value @{ name = $k; value = [string]$envVars[$k] }
}

# Folder for the pre-upgrade database backups written by deploy-release.ps1; the SQL Server service must be able to write to it.
New-Item -ItemType Directory -Force "$Root\backups" | Out-Null
icacls "$Root\backups" /grant 'NT SERVICE\MSSQL$SQLEXPRESS:(OI)(CI)M' | Out-Null

# Persistent folders: uploads and logs live outside the release folder and are linked into every release by deploy-release.ps1.
# `current` is a junction to the live release folder. The first release is an empty placeholder so the sites can be created.
$placeholder = "$Root\releases\0-initial"
New-Item -ItemType Directory -Force "$placeholder\api", "$placeholder\web\user", "$placeholder\web\admin", "$placeholder\web\staff" | Out-Null
if (-not (Test-Path "$Root\current")) { cmd /c mklink /J "$Root\current" $placeholder | Out-Null }

# Sites are created only when missing, so a re-run keeps bindings and settings you changed by hand.
if (Test-Path 'IIS:\Sites\Default Web Site') { Remove-WebSite 'Default Web Site' }
# The API listens on loopback only: the public site proxies /api, /hubs, /uploads, /seed-assets to it.
if (-not (Test-Path 'IIS:\Sites\cinema-api')) { New-WebSite -Name 'cinema-api' -PhysicalPath "$Root\current\api" -ApplicationPool $poolName -Port 5102 -IPAddress '127.0.0.1' | Out-Null }
if (-not (Test-Path 'IIS:\AppPools\cinema-web')) { New-WebAppPool 'cinema-web' | Out-Null }
Set-ItemProperty 'IIS:\AppPools\cinema-web' -Name managedRuntimeVersion -Value ''
if (-not (Test-Path 'IIS:\Sites\cinema-web')) { New-WebSite -Name 'cinema-web' -PhysicalPath "$Root\current\web\user" -ApplicationPool 'cinema-web' -Port 80 | Out-Null }
# /admin and /staff are IIS applications (not virtual directories) so each keeps its own web.config and rewrite scope.
if (-not (Get-WebApplication -Site 'cinema-web' -Name 'admin')) { New-WebApplication -Site 'cinema-web' -Name 'admin' -PhysicalPath "$Root\current\web\admin" -ApplicationPool 'cinema-web' | Out-Null }
if (-not (Get-WebApplication -Site 'cinema-web' -Name 'staff')) { New-WebApplication -Site 'cinema-web' -Name 'staff' -PhysicalPath "$Root\current\web\staff" -ApplicationPool 'cinema-web' | Out-Null }
# SignalR streams: do not let ARR buffer responses.
& $appcmd set config -section:system.webServer/proxy /responseBufferLimit:0 /commit:apphost | Out-Null
# user.web.config sets X-Forwarded-Proto through a rewrite server variable, which IIS only allows when listed here.
& $appcmd set config /section:system.webServer/rewrite/allowedServerVariables /+"[name='HTTP_X_FORWARDED_PROTO']" /commit:apphost 2>$null | Out-Null
# Hide the server header and allow the larger upload size the API accepts.
& $appcmd set config /section:requestFiltering /requestLimits.maxAllowedContentLength:52428800 /commit:apphost | Out-Null

# ---------------------------------------------------------------- 5. SSH + firewall
Step '5/6 OpenSSH server and firewall'
try {
    if ((Get-WindowsCapability -Online -Name 'OpenSSH.Server*' | Where-Object State -ne 'Installed')) {
        Add-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0' | Out-Null
    }
} catch {
    Write-Host "WARNING: Could not install OpenSSH Server ($($_.Exception.Message)). Install it manually from Settings > Apps > Optional Features, or deploy without SSH." -ForegroundColor Yellow
}
Set-Service sshd -StartupType Automatic
Start-Service sshd
# Make PowerShell the default SSH shell so deploy commands are plain PowerShell.
New-ItemProperty -Path 'HKLM:\SOFTWARE\OpenSSH' -Name DefaultShell -Value "$env:windir\System32\WindowsPowerShell\v1.0\powershell.exe" -PropertyType String -Force | Out-Null
foreach ($rule in @(@{ n = 'Cinema HTTP'; p = 80 }, @{ n = 'Cinema HTTPS'; p = 443 }, @{ n = 'Cinema SSH'; p = 22 })) {
    if (-not (Get-NetFirewallRule -DisplayName $rule.n -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $rule.n -Direction Inbound -Protocol TCP -LocalPort $rule.p -Action Allow | Out-Null
    }
}

# ---------------------------------------------------------------- 6. HTTPS (Let's Encrypt via win-acme) for domain hosts
Step '6/6 HTTPS (Let''s Encrypt via win-acme)'
if ($isDomain) {
    $wacs = "$env:ProgramFiles\win-acme"
    if (-not (Test-Path "$wacs\wacs.exe")) {
        $wacsZip = Join-Path $tmp 'win-acme.zip'
        Download 'https://github.com/win-acme/win-acme/releases/download/v2.2.9.1701/win-acme.v2.2.9.1701.x64.pluggable.zip' $wacsZip
        New-Item -ItemType Directory -Force $wacs | Out-Null
        Expand-Archive -Path $wacsZip -DestinationPath $wacs -Force
    }
    Write-Host "win-acme installed at $wacs"
    Write-Host "Run the following command to get a certificate (after DNS points $PublicHost to this server):"
    Write-Host "  & `"$wacs\wacs.exe`" --target manual --host $PublicHost --installation iis --siteid (Get-IISSite 'cinema-web').Id --store certificatestore --certificatestore My" -ForegroundColor Yellow
    Write-Host 'win-acme sets up auto-renewal as a scheduled task. After the cert is installed, HTTPS binding is added to IIS automatically.'
    Write-Host ''
    Write-Host 'If you want to run it non-interactively (after DNS is ready):'
    Write-Host "  & `"$wacs\wacs.exe`" --source manual --host $PublicHost --store certificatestore --installation iis --siteid 0 --accepttos --emailaddress admin@$PublicHost" -ForegroundColor Yellow
} else {
    Write-Host 'PublicHost is an IP address: skipping HTTPS. Buy a domain and re-run with the domain name to enable HTTPS.' -ForegroundColor Yellow
}

# ---------------------------------------------------------------- summary
$secretFile = Join-Path $Root 'secrets-DO-NOT-COMMIT.txt'
@"
Cinema server secrets, generated $(Get-Date -Format s)
SQL sa password       : $(if ($sa) { $sa } else { '(unchanged / not generated on this run)' })
SQL cinema_app login  : cinema_app / $appDbPassword
JWT signing secret    : $jwt
Public host           : $PublicHost ($scheme)
"@ | Set-Content -Path $secretFile -Encoding UTF8
icacls $secretFile /inheritance:r /grant:r 'BUILTIN\Administrators:(F)' | Out-Null
Write-Host "`nDone. Secrets were saved to $secretFile (Administrators only). Move them to a password manager and delete the file." -ForegroundColor Green
Write-Host 'Next: add your CI public key to C:\ProgramData\ssh\administrators_authorized_keys, then see deploy\windows\README.md.'
