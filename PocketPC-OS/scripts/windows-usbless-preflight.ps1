[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$IsoPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$checks = New-Object System.Collections.Generic.List[object]
$blockers = New-Object System.Collections.Generic.List[string]
$warnings = New-Object System.Collections.Generic.List[string]

function Add-Check {
    param(
        [string]$Name,
        [string]$Status,
        [string]$Detail
    )
    $checks.Add([pscustomobject]@{
        Check = $Name
        Status = $Status
        Detail = $Detail
    }) | Out-Null
}

function Add-Blocker {
    param([string]$Message)
    $blockers.Add($Message) | Out-Null
}

function Add-Warning {
    param([string]$Message)
    $warnings.Add($Message) | Out-Null
}

# GetFirmwareType is read-only. 1 = legacy BIOS, 2 = UEFI.
if (-not ("PocketPCFirmwareProbe" -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class PocketPCFirmwareProbe
{
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool GetFirmwareType(out uint firmwareType);
}
"@
}

$firmwareCode = [uint32]0
$firmwareOk = [PocketPCFirmwareProbe]::GetFirmwareType([ref]$firmwareCode)
$firmware = "Unknown"
if ($firmwareOk) {
    switch ($firmwareCode) {
        1 { $firmware = "Legacy BIOS" }
        2 { $firmware = "UEFI" }
        default { $firmware = "Unknown ($firmwareCode)" }
    }
}
if ($firmware -eq "UEFI") {
    Add-Check -Name "Firmware mode" -Status "PASS" -Detail $firmware
}
else {
    Add-Check -Name "Firmware mode" -Status "BLOCKED" -Detail $firmware
    Add-Blocker "This Windows-only boot path requires UEFI firmware."
}

# Do not alter firmware settings or attempt to change Secure Boot.
$secureBoot = $null
if ($firmware -eq "UEFI") {
    try {
        $secureBoot = [bool](Confirm-SecureBootUEFI -ErrorAction Stop)
        if ($secureBoot) {
            Add-Check -Name "Secure Boot" -Status "BLOCKED" -Detail "Enabled; this preview GRUB loader is not Secure Boot signed."
            Add-Blocker "Secure Boot is enabled. This preview does not support it; leave the setting unchanged."
        }
        else {
            Add-Check -Name "Secure Boot" -Status "PASS" -Detail "Disabled"
        }
    }
    catch {
        Add-Check -Name "Secure Boot" -Status "UNKNOWN" -Detail "Windows could not report the state: $($_.Exception.Message)"
        Add-Blocker "Secure Boot state could not be verified. No boot changes are safe to plan."
    }
}
else {
    Add-Check -Name "Secure Boot" -Status "NOT CHECKED" -Detail "UEFI mode was not detected."
}

# Locate the EFI System Partition without assigning it a drive letter or mounting it.
$efiGuid = "c12a7328-f81f-11d2-ba4b-00a0c93ec93b"
try {
    $espPartitions = @(Get-Partition -ErrorAction Stop | Where-Object {
        ([string]$_.GptType).Trim("{}") -ieq $efiGuid
    })
    if ($espPartitions.Count -gt 0) {
        $espDetails = ($espPartitions | ForEach-Object {
            "Disk $($_.DiskNumber), partition $($_.PartitionNumber), $([math]::Round($_.Size / 1GB, 1)) GiB"
        }) -join "; "
        Add-Check -Name "EFI System Partition" -Status "PASS" -Detail $espDetails
    }
    else {
        Add-Check -Name "EFI System Partition" -Status "BLOCKED" -Detail "No GPT EFI System Partition was detected."
        Add-Blocker "No EFI System Partition was detected."
    }
}
catch {
    Add-Check -Name "EFI System Partition" -Status "UNKNOWN" -Detail $_.Exception.Message
    Add-Blocker "Windows could not inspect the partition table."
}

# Validate the caller-supplied ISO path; never copy or move it.
try {
    $iso = Get-Item -LiteralPath $IsoPath -ErrorAction Stop
    if ($iso.PSIsContainer -or $iso.Extension -ine ".iso" -or $iso.Length -le 0) {
        throw "The supplied path is not a non-empty ISO file."
    }
    $fullIsoPath = $iso.FullName
    $driveRoot = [System.IO.Path]::GetPathRoot($fullIsoPath)
    if ($driveRoot -notmatch "^[A-Za-z]:\\$") {
        throw "The ISO must be on a local drive with a drive letter."
    }
    $drive = [System.IO.DriveInfo]::new($driveRoot)
    if (-not $drive.IsReady) {
        throw "The ISO volume is not ready."
    }
    if ($drive.DriveType -ne [System.IO.DriveType]::Fixed) {
        Add-Check -Name "ISO storage" -Status "BLOCKED" -Detail "The ISO is not on a fixed internal volume."
        Add-Blocker "Place the ISO on a fixed internal NTFS volume that will be kept."
    }
    elseif ($drive.DriveFormat -ne "NTFS") {
        Add-Check -Name "ISO storage" -Status "BLOCKED" -Detail "Filesystem: $($drive.DriveFormat)"
        Add-Blocker "The preview internal-disk loader expects the ISO on an NTFS volume."
    }
    else {
        Add-Check -Name "ISO storage" -Status "PASS" -Detail "$fullIsoPath ($($drive.DriveFormat), fixed, $([math]::Round($drive.AvailableFreeSpace / 1GB, 1)) GiB free)"
    }

    # A normal GRUB NTFS module cannot read the contents of an encrypted Windows volume.
    $bitLockerChecked = $false
    if (Get-Command -Name Get-BitLockerVolume -ErrorAction SilentlyContinue) {
        try {
            $mountPoint = $driveRoot.Substring(0, 2)
            $volume = Get-BitLockerVolume -MountPoint $mountPoint -ErrorAction Stop
            $volumeStatus = [string]$volume.VolumeStatus
            $encryptionPercent = [int]$volume.EncryptionPercentage
            $bitLockerChecked = $true
            if ($volumeStatus -in @("FullyEncrypted", "EncryptionInProgress", "EncryptionPaused") -or $encryptionPercent -gt 0) {
                Add-Check -Name "BitLocker" -Status "BLOCKED" -Detail "$volumeStatus ($encryptionPercent% encrypted)"
                Add-Blocker "The ISO volume is BitLocker-encrypted. Use a separate, unencrypted internal NTFS data volume; do not suspend or decrypt the Windows volume."
            }
            elseif ($volumeStatus -eq "FullyDecrypted") {
                Add-Check -Name "BitLocker" -Status "PASS" -Detail "The ISO volume is fully decrypted."
            }
            else {
                Add-Check -Name "BitLocker" -Status "UNKNOWN" -Detail "Unrecognized volume state: $volumeStatus"
                Add-Warning "BitLocker state could not be interpreted; verify the ISO volume before continuing."
            }
        }
        catch {
            Add-Check -Name "BitLocker" -Status "UNKNOWN" -Detail $_.Exception.Message
            Add-Warning "Windows could not report BitLocker state for the ISO volume."
        }
    }
    if (-not $bitLockerChecked) {
        Add-Check -Name "BitLocker" -Status "NOT CHECKED" -Detail "Get-BitLockerVolume is not available in this Windows installation."
        Add-Warning "BitLocker state was not checked. Confirm the selected ISO volume is not encrypted."
    }
}
catch {
    Add-Check -Name "ISO file" -Status "BLOCKED" -Detail $_.Exception.Message
    Add-Blocker "The supplied ISO path could not be validated."
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
$isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
    Add-Check -Name "Administrator context" -Status "PASS" -Detail "Elevated session detected."
}
else {
    Add-Check -Name "Administrator context" -Status "WARNING" -Detail "Read-only checks ran without elevation; a future firmware-entry setup would require an administrator."
    Add-Warning "Run the eventual firmware-entry setup from an elevated Windows session; this preflight itself makes no changes."
}

Write-Host ""
Write-Host "POCKETPC OS — WINDOWS USB-FREE UEFI PREFLIGHT" -ForegroundColor Cyan
Write-Host "Read-only check. No ESP, BCD, NVRAM, BitLocker, or boot-order changes are made."
$checks | Format-Table -AutoSize -Wrap

if ($warnings.Count -gt 0) {
    Write-Host ""
    Write-Host "WARNINGS" -ForegroundColor Yellow
    foreach ($message in $warnings) {
        Write-Host " - $message" -ForegroundColor Yellow
    }
}

if ($blockers.Count -gt 0) {
    Write-Host ""
    Write-Host "NOT READY" -ForegroundColor Red
    foreach ($message in $blockers) {
        Write-Host " - $message" -ForegroundColor Red
    }
    exit 2
}

Write-Host ""
Write-Host "READINESS CHECK PASSED" -ForegroundColor Green
Write-Host "This is not an installer and has not registered a firmware boot entry."
exit 0
