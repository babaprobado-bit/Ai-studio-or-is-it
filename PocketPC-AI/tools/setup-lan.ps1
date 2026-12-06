$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$stateDir = if ($env:POCKETPC_DATA_DIR) { [System.IO.Path]::GetFullPath($env:POCKETPC_DATA_DIR) } else { Join-Path $projectRoot ".local" }
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

$configs = Get-NetIPConfiguration | Where-Object {
    $_.NetAdapter.Status -eq "Up" -and
    $_.IPv4DefaultGateway -ne $null -and
    $_.IPv4Address -ne $null
}
$ip = $null
foreach ($config in $configs) {
    foreach ($candidate in $config.IPv4Address) {
        if ($candidate.IPAddress -and $candidate.IPAddress -notlike "169.254.*" -and $candidate.IPAddress -ne "127.0.0.1") {
            $ip = $candidate.IPAddress
            break
        }
    }
    if ($ip) { break }
}
if (-not $ip) {
    throw "No active private IPv4 network was found. Connect the Windows PC to the same Wi-Fi network as the phone and run this script again."
}

$certificate = New-SelfSignedCertificate -Subject "CN=PocketPC AI local" -DnsName @("localhost", $env:COMPUTERNAME, $ip) -CertStoreLocation "Cert:\CurrentUser\My" -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyExportPolicy Exportable -KeyUsage DigitalSignature, KeyEncipherment -Type SSLServerAuthentication -NotAfter (Get-Date).AddMonths(12)

# RNGCryptoServiceProvider is available in Windows PowerShell 5.1 and newer PowerShell versions.
$randomBytes = New-Object byte[] 36
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
$plainPassword = [Convert]::ToBase64String($randomBytes)
$securePassword = ConvertTo-SecureString -String $plainPassword -AsPlainText -Force

$pfxPath = Join-Path $stateDir "server.pfx"
Export-PfxCertificate -Cert $certificate -FilePath $pfxPath -Password $securePassword | Out-Null

$hashBytes = $certificate.GetCertHash([System.Security.Cryptography.HashAlgorithmName]::SHA256)
$fingerprint = ([BitConverter]::ToString($hashBytes)).Replace("-", ":")

$config = [ordered]@{
    version = 1
    ip = $ip
    pfxPath = $pfxPath
    passphrase = $plainPassword
    fingerprint = $fingerprint
    createdAt = (Get-Date).ToUniversalTime().ToString("o")
}

$configPath = Join-Path $stateDir "lan-config.json"
if (Test-Path -LiteralPath $configPath) {
    try {
        $existing = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
        $existingPfx = [string]$existing.pfxPath
        $existingIp = [System.Net.IPAddress]::Parse([string]$existing.ip)
        $validFingerprint = ([string]$existing.fingerprint) -match '^[A-Fa-f0-9:]{64,95} -Depth 4 | Set-Content -Path $configPath -Encoding UTF8

# Restrict the private key export, passphrase, and pairing registry to this Windows user.
$currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$grant = "*" + $currentSid + ":(OI)(CI)F"
& icacls $stateDir /inheritance:r /grant:r $grant /T /C | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Could not restrict the local certificate folder permissions."
}

Write-Host ""
Write-Host "PocketPC AI LAN certificate created." -ForegroundColor Green
Write-Host ("Windows PC address: https://" + $ip + ":8787")
Write-Host ("SHA-256 fingerprint: " + $fingerprint)
Write-Host ""
Write-Host "The certificate and private passphrase are stored in the ignored .local folder."
Write-Host "Do not share that folder or commit it to GitHub."
Write-Host ""
Write-Host "Next: open PocketPC AI Windows or run npm run start:lan from the PocketPC-AI folder."
Write-Host "The one-time pairing code will appear in the server terminal."

        if ($existing.version -eq 1 -and $existingIp.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and -not [string]::IsNullOrWhiteSpace([string]$existing.passphrase) -and $validFingerprint -and [System.IO.Path]::IsPathFullyQualified($existingPfx) -and (Test-Path -LiteralPath $existingPfx -PathType Leaf)) {
            Write-Host "Existing LAN certificate configuration is valid."
            exit 0
        }
    } catch {
        Write-Host "Existing LAN configuration is invalid; regenerating it."
    }
}

$config | ConvertTo-Json -Depth 4 | Set-Content -Path $configPath -Encoding UTF8

# Restrict the private key export, passphrase, and pairing registry to this Windows user.
$currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$grant = "*" + $currentSid + ":(OI)(CI)F"
& icacls $stateDir /inheritance:r /grant:r $grant /T /C | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Could not restrict the local certificate folder permissions."
}

Write-Host ""
Write-Host "PocketPC AI LAN certificate created." -ForegroundColor Green
Write-Host ("Windows PC address: https://" + $ip + ":8787")
Write-Host ("SHA-256 fingerprint: " + $fingerprint)
Write-Host ""
Write-Host "The certificate and private passphrase are stored in the ignored .local folder."
Write-Host "Do not share that folder or commit it to GitHub."
Write-Host ""
Write-Host "Next: open PocketPC AI Windows or run npm run start:lan from the PocketPC-AI folder."
Write-Host "The one-time pairing code will appear in the server terminal."
