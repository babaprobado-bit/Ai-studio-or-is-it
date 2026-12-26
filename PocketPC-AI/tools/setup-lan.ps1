param([switch]$ValidateOnly)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$stateDir = if (-not [string]::IsNullOrWhiteSpace($env:POCKETPC_DATA_DIR)) {
    [System.IO.Path]::GetFullPath($env:POCKETPC_DATA_DIR)
} else {
    Join-Path $projectRoot ".local"
}
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

function Test-PrivateIPv4Address {
    param([string]$Address)
    try { $parsed = [System.Net.IPAddress]::Parse($Address) } catch { return $false }
    if ($parsed.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { return $false }
    $bytes = $parsed.GetAddressBytes()
    return (
        $bytes[0] -eq 10 -or
        ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or
        ($bytes[0] -eq 192 -and $bytes[1] -eq 168)
    )
}

function Protect-StateDirectory {
    param([string]$Path)
    $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $userGrant = "*" + $sid + ":(OI)(CI)F"
    $systemGrant = "*S-1-5-18:(OI)(CI)F"
    $adminsGrant = "*S-1-5-32-544:(OI)(CI)F"
    & icacls.exe $Path /inheritance:r /grant:r $userGrant $systemGrant $adminsGrant /T /C
    if ($LASTEXITCODE -ne 0) { throw "Could not restrict the LAN certificate folder permissions." }

    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
    Write-Host ("LAN ACL identity: " + $identity.Name + " (" + $sid + ")")
    & icacls.exe $Path

    # Grant trusted principals directly on sensitive files instead of relying
    # only on directory inheritance.
    $fileUserGrant = "*" + $sid + ":F"
    $fileSystemGrant = "*S-1-5-18:F"
    $fileAdminsGrant = "*S-1-5-32-544:F"
    foreach ($fileName in @("lan-config.json", "server.pfx")) {
        $filePath = Join-Path $Path $fileName
        if (Test-Path -LiteralPath $filePath -PathType Leaf) {
            & icacls.exe $filePath /inheritance:r /grant:r $fileUserGrant $fileSystemGrant $fileAdminsGrant
            if ($LASTEXITCODE -ne 0) { throw "Could not protect LAN state file: $fileName" }
            & icacls.exe $filePath
        }
    }
}
function Get-Sha256Fingerprint {
    param([System.Security.Cryptography.X509Certificates.X509Certificate2]$Certificate)
    $bytes = $Certificate.GetCertHash([System.Security.Cryptography.HashAlgorithmName]::SHA256)
    return ([BitConverter]::ToString($bytes)).Replace("-", ":")
}

$ip = $null
$configurations = Get-NetIPConfiguration | Where-Object {
    $_.NetAdapter.Status -eq "Up" -and $_.IPv4DefaultGateway -ne $null -and $_.IPv4Address -ne $null
}
foreach ($configuration in $configurations) {
    foreach ($candidate in $configuration.IPv4Address) {
        if (Test-PrivateIPv4Address ([string]$candidate.IPAddress)) {
            $ip = [string]$candidate.IPAddress
            break
        }
    }
    if ($ip) { break }
}
if (-not $ip) {
    throw "No active private IPv4 network was found. Connect the Windows PC to the same Wi-Fi network as the phone and run this script again."
}

$configPath = Join-Path $stateDir "lan-config.json"
$pfxPath = Join-Path $stateDir "server.pfx"
if (Test-Path -LiteralPath $configPath -PathType Leaf) {
    $existingCertificate = $null
    try {
        $existing = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
        $existingIp = [System.Net.IPAddress]::Parse([string]$existing.ip)
        $existingPfx = [System.IO.Path]::GetFullPath([string]$existing.pfxPath)
        $fingerprintText = [string]$existing.fingerprint
        $fingerprintShapeValid = $fingerprintText -match '^[A-Fa-f0-9]{2}(:[A-Fa-f0-9]{2}){31}$'
        $configValid = (
            $existing.version -eq 1 -and
            $existingIp.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and
            $existingIp.ToString() -eq $ip -and
            -not [string]::IsNullOrWhiteSpace([string]$existing.passphrase) -and
            $fingerprintShapeValid -and
            [System.IO.Path]::IsPathFullyQualified($existingPfx) -and
            (Test-Path -LiteralPath $existingPfx -PathType Leaf)
        )
        if ($configValid) {
            $existingCertificate = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 -ArgumentList @($existingPfx, [string]$existing.passphrase)
            $actualFingerprint = Get-Sha256Fingerprint $existingCertificate
            $configValid = ($existingCertificate.NotAfter -gt (Get-Date) -and $actualFingerprint -eq $fingerprintText)
        }
        if ($existingCertificate) { $existingCertificate.Dispose(); $existingCertificate = $null }
        if ($configValid) {
            Protect-StateDirectory $stateDir
            Write-Host "Existing LAN certificate configuration is valid."
            Write-Host ("Windows PC address: https://" + $ip + ":8787")
            Write-Host ("SHA-256 fingerprint: " + $fingerprintText)
            return
        }
    } catch {
        if ($existingCertificate) { $existingCertificate.Dispose() }
        Write-Host "Existing LAN configuration is invalid; regenerating it."
    }
}
if ($ValidateOnly) { throw "A valid LAN certificate configuration was not found." }

$dnsNames = @("localhost")
if (-not [string]::IsNullOrWhiteSpace($env:COMPUTERNAME)) { $dnsNames += $env:COMPUTERNAME }
$dnsNames += $ip
$certificate = New-SelfSignedCertificate -Subject "CN=PocketPC AI local" -DnsName $dnsNames -CertStoreLocation "Cert:\CurrentUser\My" -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyExportPolicy Exportable -KeyUsage DigitalSignature, KeyEncipherment -Type SSLServerAuthentication -NotAfter (Get-Date).AddMonths(12)

$tempConfigPath = $configPath + "." + $PID + ".tmp"
try {
    $randomBytes = New-Object byte[] 36
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
    $plainPassword = [Convert]::ToBase64String($randomBytes)
    $securePassword = ConvertTo-SecureString -String $plainPassword -AsPlainText -Force
    Export-PfxCertificate -Cert $certificate -FilePath $pfxPath -Password $securePassword -Force | Out-Null
    $fingerprint = Get-Sha256Fingerprint $certificate
    $config = [ordered]@{
        version = 1
        ip = $ip
        pfxPath = $pfxPath
        passphrase = $plainPassword
        fingerprint = $fingerprint
        createdAt = (Get-Date).ToUniversalTime().ToString("o")
    }
    $json = ConvertTo-Json -InputObject $config -Depth 4
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tempConfigPath, $json, $utf8)
    Move-Item -LiteralPath $tempConfigPath -Destination $configPath -Force
    Protect-StateDirectory $stateDir
} catch {
    Remove-Item -LiteralPath $tempConfigPath -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $pfxPath -Force -ErrorAction SilentlyContinue
    throw
} finally {
    if ($certificate) {
        $thumbprint = $certificate.Thumbprint
        $certificate.Dispose()
        if ($thumbprint) {
            Remove-Item -LiteralPath ("Cert:\CurrentUser\My\" + $thumbprint) -Force -ErrorAction SilentlyContinue
        }
    }
}

Write-Host ""
Write-Host "PocketPC AI LAN certificate created." -ForegroundColor Green
Write-Host ("Windows PC address: https://" + $ip + ":8787")
Write-Host ("SHA-256 fingerprint: " + $fingerprint)
Write-Host ""
Write-Host "The certificate and private passphrase are stored in the ignored local state folder."
Write-Host "Do not share that folder or commit it to GitHub."
Write-Host ""
Write-Host "Next: open PocketPC AI Windows or run npm run start:lan from the PocketPC-AI folder."
Write-Host "The one-time pairing code will appear in the server terminal."
