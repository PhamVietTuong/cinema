# Runs the k6 performance suite one script after another and prints a pass/fail table.
#   pwsh performance/run-all.ps1 -AdminEmail admin@cinema.vn -AdminPassword '...' [-Users 10] [-Only smoke,load]
# The API must already be running (Release build) with RateLimiting__AuthPermitLimit=1000 and Payments__EnableSandbox=true,
# AND with real e-mail off (Smtp__Host, Smtp__User, Smtp__Password and Smtp__From each set to ' ', a single space: in PowerShell
# '' deletes the variable and changes nothing): these scripts create hundreds of users and
# bookings, and with SMTP configured each one sends a real e-mail and exhausts the mailbox's daily quota (see README.md).
# Write-path scripts create their own throwaway showtime and users and remove them again (see performance/README.md).
# Logs and summaries go to E:\cinema\.local\logs (git-ignored). Stress, spike, soak and breakpoint push the API to its limits
# on purpose, so they are skipped unless -Heavy is given.
param(
    [Parameter(Mandatory)] [string] $AdminEmail,
    [Parameter(Mandatory)] [string] $AdminPassword,
    [int] $Users = 10,
    [string[]] $Only,
    [string] $VnPayHashSecret,   # the API's throwaway Payments__VnPay__HashSecret; enables vnpay-ipn
    [switch] $Heavy
)

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
New-Item -ItemType Directory -Force "$root\.local\logs" | Out-Null

$suite = @(
    @{ Name = 'smoke';              Args = @() },
    @{ Name = 'load';               Args = @() },
    @{ Name = 'catalog-browse';     Args = @() },
    @{ Name = 'auth';               Args = @() },
    @{ Name = 'booking-contention'; Args = @() },
    @{ Name = 'booking-contention-multi'; Args = @() },
    @{ Name = 'booking-flow';       Args = @() },
    @{ Name = 'payment-flow';       Args = @() },
    @{ Name = 'counter-sale';       Args = @() },
    @{ Name = 'customer-account';   Args = @() },
    @{ Name = 'admin-reports';      Args = @() },
    @{ Name = 'admin-lists';        Args = @() },
    @{ Name = 'admin-crud';         Args = @() },
    @{ Name = 'admin-users-showtimes'; Args = @() },
    @{ Name = 'staff-ops';          Args = @() },
    @{ Name = 'seat-hub';           Args = @('-e', 'MODE=spread') },
    @{ Name = 'seat-hub';           Args = @('-e', 'MODE=contend'); Label = 'seat-hub-contend' }
)
if ($VnPayHashSecret) {
    $suite += @{ Name = 'vnpay-ipn'; Args = @('-e', "VNPAY_HASH_SECRET=$VnPayHashSecret") }
}
if ($Heavy) {
    $suite += @(
        @{ Name = 'stress'; Args = @() },
        @{ Name = 'spike-endurance'; Args = @(); Label = 'spike' },
        @{ Name = 'spike-endurance'; Args = @('-e', 'SCENARIO=soak'); Label = 'soak' },   # 32 minutes
        @{ Name = 'breakpoint'; Args = @() }
    )
}

$results = @()
foreach ($item in $suite) {
    $label = if ($item.Label) { $item.Label } else { $item.Name }
    if ($Only -and ($Only -notcontains $label) -and ($Only -notcontains $item.Name)) {
        continue
    }
    Write-Host "=== $label"
    $log = "$root\.local\logs\k6-$label.txt"
    k6 run --quiet -e "ADMIN_EMAIL=$AdminEmail" -e "ADMIN_PASSWORD=$AdminPassword" -e "USERS=$Users" @($item.Args) "performance/k6/$($item.Name).js" *> $log
    $results += [pscustomobject]@{ Script = $label; ExitCode = $LASTEXITCODE; Log = $log }
}

$results | Format-Table -AutoSize
if ($results | Where-Object { $_.ExitCode -ne 0 }) {
    exit 1
}
