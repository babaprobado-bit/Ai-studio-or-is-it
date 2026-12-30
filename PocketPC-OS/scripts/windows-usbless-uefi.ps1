[CmdletBinding()]
param(
    [string]$IsoPath,
    [string]$LoaderPath,
    [switch]$Install,
    [switch]$Remove,
    [switch]$SelfTest
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$GlobalGuid = "{8BE4DF61-93CA-11D2-AA0D-00E098032B8C}"
$EspTypeGuid = "c12a7328-f81f-11d2-ba4b-00a0c93ec93b"
$EfiPath = "\EFI\PocketPCOS\grubx64.efi"
$ExpectedIso = "PocketPC-OS\PocketPC-OS-dev-amd64.iso"
# ProgramData is present on Windows. PowerShell CI runs on Linux too, where
# it is absent; self-tests use the platform temporary directory and never
# touch firmware variables.
$StateRoot = if ([string]::IsNullOrWhiteSpace($env:ProgramData)) {
    [IO.Path]::GetTempPath()
} else {
    $env:ProgramData
}
$StatePath = Join-Path $StateRoot "PocketPCOS\windows-uefi-entry.json"

if ($Install -and $Remove) { throw "Use only one of -Install or -Remove." }

if (-not ("PocketPCUefiNativeV1" -as [type])) {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class PocketPCUefiNativeV1 {
    [StructLayout(LayoutKind.Sequential)] private struct LUID { public uint LowPart; public int HighPart; }
    [StructLayout(LayoutKind.Sequential)] private struct LUID_ATTR { public LUID Luid; public uint Attributes; }
    [StructLayout(LayoutKind.Sequential)] private struct TOKEN_PRIVS { public uint Count; public LUID_ATTR Entry; }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true, EntryPoint="GetFirmwareEnvironmentVariableExW")]
    private static extern uint GetVar(string name, string guid, byte[] data, uint size, out uint attrs);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true, EntryPoint="SetFirmwareEnvironmentVariableExW")]
    private static extern bool SetVar(string name, string guid, byte[] data, uint size, uint attrs);
    [DllImport("advapi32.dll", SetLastError=true)] private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool LookupPrivilegeValue(string system, string name, out LUID luid);
    [DllImport("advapi32.dll", SetLastError=true)] private static extern bool AdjustTokenPrivileges(IntPtr token, bool disable, ref TOKEN_PRIVS state, uint length, IntPtr previous, IntPtr returned);
    [DllImport("kernel32.dll")] private static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
    public static byte[] Read(string name, string guid, out uint attrs, out int error) {
        byte[] b = new byte[131072];
        uint n = GetVar(name, guid, b, (uint)b.Length, out attrs);
        if (n == 0) { error = Marshal.GetLastWin32Error(); return null; }
        if (n > b.Length) { error = 122; return null; }
        Array.Resize(ref b, (int)n); error = 0; return b;
    }
    public static bool Write(string name, string guid, byte[] data, uint attrs, out int error) {
        bool ok = SetVar(name, guid, data, data == null ? 0u : (uint)data.Length, attrs);
        error = ok ? 0 : Marshal.GetLastWin32Error(); return ok;
    }
    public static bool EnablePrivilege(out int error) {
        IntPtr token;
        if (!OpenProcessToken(GetCurrentProcess(), 0x28, out token)) { error = Marshal.GetLastWin32Error(); return false; }
        try {
            LUID luid;
            if (!LookupPrivilegeValue(null, "SeSystemEnvironmentPrivilege", out luid)) { error = Marshal.GetLastWin32Error(); return false; }
            TOKEN_PRIVS p = new TOKEN_PRIVS(); p.Count = 1; p.Entry.Luid = luid; p.Entry.Attributes = 2;
            if (!AdjustTokenPrivileges(token, false, ref p, 0, IntPtr.Zero, IntPtr.Zero)) { error = Marshal.GetLastWin32Error(); return false; }
            error = Marshal.GetLastWin32Error(); return error != 1300;
        } finally { CloseHandle(token); }
    }
}
"@
}

if (-not ("PocketPCFirmwareProbeV1" -as [type])) {
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class PocketPCFirmwareProbeV1 {
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool GetFirmwareType(out uint value);
}
"@
}

function Get-FirmwareMode {
    [uint32]$mode = 0
    if (-not [PocketPCFirmwareProbeV1]::GetFirmwareType([ref]$mode)) { throw "Could not identify firmware mode." }
    if ($mode -eq 2) { return "UEFI" }
    if ($mode -eq 1) { return "Legacy BIOS" }
    return "Unknown"
}
function Test-Admin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($id)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
function Read-Uefi {
    param([string]$Name)
    [uint32]$attrs = 0
    [int]$err = 0
    $data = [PocketPCUefiNativeV1]::Read($Name, $GlobalGuid, [ref]$attrs, [ref]$err)
    if ($null -eq $data) {
        if ($err -eq 203) { return [pscustomobject]@{ Found = $false; Data = $null; Attributes = [uint32]0; Error = $err } }
        throw "Could not read UEFI variable $Name (Win32 $err)."
    }
    return [pscustomobject]@{ Found = $true; Data = $data; Attributes = $attrs; Error = 0 }
}
function Write-Uefi {
    param([string]$Name, [AllowNull()][byte[]]$Data, [uint32]$Attributes)
    [int]$err = 0
    if (-not [PocketPCUefiNativeV1]::Write($Name, $GlobalGuid, $Data, $Attributes, [ref]$err)) {
        throw "Could not write UEFI variable $Name (Win32 $err)."
    }
}
function Enable-UefiPrivilege {
    [int]$err = 0
    if (-not [PocketPCUefiNativeV1]::EnablePrivilege([ref]$err)) {
        throw "Could not enable SeSystemEnvironmentPrivilege (Win32 $err). Run elevated PowerShell."
    }
}
function Equal-Bytes {
    param([byte[]]$A, [byte[]]$B)
    if ($null -eq $A -or $null -eq $B -or $A.Length -ne $B.Length) { return $false }
    return [Convert]::ToBase64String($A) -ceq [Convert]::ToBase64String($B)
}
function Hash-Bytes {
    param([byte[]]$Data)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($Data))).Replace("-", "").ToLowerInvariant() }
    finally { $sha.Dispose() }
}
function Build-LoadOption {
    param([uint32]$PartitionNumber, [uint64]$StartLba, [uint64]$SizeLba, [Guid]$PartitionGuid, [string]$Path)
    if ($PartitionNumber -lt 1 -or $PartitionGuid -eq [Guid]::Empty) { throw "Invalid EFI partition identity." }
    if ($Path -cne "\EFI\PocketPCOS\grubx64.efi") { throw "Unexpected EFI path." }
    $description = [Text.Encoding]::Unicode.GetBytes(("AI OS (Internal Disk)" + [char]0))
    $hd = New-Object byte[] 42
    $hd[0] = 4
    $hd[1] = 1
    [BitConverter]::GetBytes([uint16]42).CopyTo($hd, 2)
    [BitConverter]::GetBytes($PartitionNumber).CopyTo($hd, 4)
    [BitConverter]::GetBytes($StartLba).CopyTo($hd, 8)
    [BitConverter]::GetBytes($SizeLba).CopyTo($hd, 16)
    $PartitionGuid.ToByteArray().CopyTo($hd, 24)
    $hd[40] = 2
    $hd[41] = 2
    $pathBytes = [Text.Encoding]::Unicode.GetBytes(($Path + [char]0))
    $nodeLength = 4 + $pathBytes.Length
    $fileNode = New-Object byte[] $nodeLength
    $fileNode[0] = 4
    $fileNode[1] = 4
    [BitConverter]::GetBytes([uint16]$nodeLength).CopyTo($fileNode, 2)
    $pathBytes.CopyTo($fileNode, 4)
    $end = [byte[]](0x7F, 0xFF, 0x04, 0x00)
    $pathSize = $hd.Length + $fileNode.Length + $end.Length
    $result = New-Object byte[] (6 + $description.Length + $pathSize)
    [BitConverter]::GetBytes([uint32]1).CopyTo($result, 0)
    [BitConverter]::GetBytes([uint16]$pathSize).CopyTo($result, 4)
    $offset = 6
    $description.CopyTo($result, $offset)
    $offset += $description.Length
    $hd.CopyTo($result, $offset)
    $offset += $hd.Length
    $fileNode.CopyTo($result, $offset)
    $offset += $fileNode.Length
    $end.CopyTo($result, $offset)
    return ,$result
}
function Decode-BootOrder {
    param([byte[]]$Data)
    if ($null -eq $Data -or $Data.Length -eq 0 -or ($Data.Length % 2) -ne 0) { throw "BootOrder is empty or malformed." }
    $list = New-Object System.Collections.Generic.List[uint16]
    for ($i = 0; $i -lt $Data.Length; $i += 2) { $list.Add([BitConverter]::ToUInt16($Data, $i)) }
    return $list.ToArray()
}
function Encode-BootOrder {
    param([uint16[]]$Numbers)
    $data = New-Object byte[] ($Numbers.Length * 2)
    for ($i = 0; $i -lt $Numbers.Length; $i++) { [BitConverter]::GetBytes($Numbers[$i]).CopyTo($data, $i * 2) }
    return ,$data
}
function Add-BootNumberToOrder {
    param([byte[]]$Data, [uint16]$Number)
    [uint16[]]$numbers = Decode-BootOrder -Data $Data
    if ($numbers -contains $Number) { return $null }
    $combined = New-Object System.Collections.Generic.List[uint16]
    foreach ($entry in $numbers) { $combined.Add([uint16]$entry) }
    $combined.Add($Number)
    $encoded = Encode-BootOrder -Numbers ([uint16[]]$combined.ToArray())
    return ,$encoded
}
function Remove-BootNumberFromOrder {
    param([byte[]]$Data, [uint16]$Number)
    [uint16[]]$numbers = Decode-BootOrder -Data $Data
    $remaining = New-Object System.Collections.Generic.List[uint16]
    foreach ($entry in $numbers) {
        if ([uint16]$entry -ne $Number) { $remaining.Add([uint16]$entry) }
    }
    if ($remaining.Count -eq $numbers.Length) { return $null }
    if ($remaining.Count -eq 0) { throw "Removing this entry would leave BootOrder empty; preserving the firmware entry." }
    $encoded = Encode-BootOrder -Numbers ([uint16[]]$remaining.ToArray())
    return ,$encoded
}
function Write-State {
    param($State)
    $folder = Split-Path -Parent $StatePath
    if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder -Force | Out-Null }
    $tmp = "$StatePath.$PID.tmp"
    [IO.File]::WriteAllText($tmp, ($State | ConvertTo-Json -Depth 4), [Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $tmp -Destination $StatePath -Force
}
function Mount-SystemEsp {
    $used = @([IO.DriveInfo]::GetDrives() | ForEach-Object { $_.Name.Substring(0, 1).ToUpperInvariant() })
    foreach ($n in 90..68) {
        $letter = [string][char]$n
        if ($used -contains $letter) { continue }
        $mount = $letter + ":"
        $proc = Start-Process -FilePath "$env:SystemRoot\System32\mountvol.exe" -ArgumentList @($mount, "/S") -Wait -PassThru -NoNewWindow
        if ($proc.ExitCode -ne 0) { continue }
        try {
            $parts = @(Get-Partition -DriveLetter ([char]$letter) -ErrorAction Stop)
            if ($parts.Count -ne 1) { throw "Could not identify the mounted system ESP." }
            $part = $parts[0]
            if (([string]$part.GptType).Trim("{}") -ine $EspTypeGuid) { throw "Mounted system partition is not an ESP." }
            $disk = Get-Disk -Number $part.DiskNumber -ErrorAction Stop
            if ([string]$disk.PartitionStyle -ine "GPT") { throw "System ESP is not on GPT." }
            $sector = [uint64]$disk.LogicalSectorSize
            if ($sector -eq 0 -or ([uint64]$part.Offset % $sector) -ne 0 -or ([uint64]$part.Size % $sector) -ne 0) { throw "ESP geometry is invalid." }
            $guid = [Guid]([string]$part.Guid)
            if ($guid -eq [Guid]::Empty) { throw "Could not read ESP unique GUID." }
            return [pscustomobject]@{
                Letter = $letter
                Root = $mount + "\"
                PartitionNumber = [uint32]$part.PartitionNumber
                StartLba = [uint64]($part.Offset / $sector)
                SizeLba = [uint64]($part.Size / $sector)
                Guid = $guid
            }
        } catch {
            & "$env:SystemRoot\System32\mountvol.exe" $mount /D | Out-Null
            throw
        }
    }
    throw "Could not temporarily mount the Windows system ESP."
}
function Dismount-SystemEsp {
    param([string]$Letter)
    if ([string]::IsNullOrWhiteSpace($Letter)) { return }
    $mount = $Letter + ":"
    & "$env:SystemRoot\System32\mountvol.exe" $mount /D | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Warning ("Could not remove temporary ESP mount point " + $mount) }
}
function Test-EfiFile {
    param([string]$Path)
    $b = [IO.File]::ReadAllBytes($Path)
    if ($b.Length -lt 512 -or $b[0] -ne 0x4D -or $b[1] -ne 0x5A) { throw "Loader is not PE." }
    $pe = [BitConverter]::ToInt32($b, 0x3C)
    if ($pe -lt 64 -or ($pe + 92) -ge $b.Length -or $b[$pe] -ne 0x50 -or $b[$pe + 1] -ne 0x45) { throw "Loader PE header is invalid." }
    if ([BitConverter]::ToUInt16($b, $pe + 4) -ne 0x8664 -or [BitConverter]::ToUInt16($b, $pe + 24) -ne 0x20B -or [BitConverter]::ToUInt16($b, $pe + 92) -ne 10) { throw "Loader must be x86_64 PE32+ EFI." }
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Assert-UefiAndSecureBoot {
    if ((Get-FirmwareMode) -ne "UEFI") { throw "Windows must run in UEFI mode." }
    try {
        if (Confirm-SecureBootUEFI -ErrorAction Stop) { throw "Secure Boot is enabled. This unsigned preview loader is unsupported; do not disable Secure Boot." }
    } catch {
        if ($_.Exception.Message -like "Secure Boot is enabled*") { throw }
        throw "Secure Boot state is unknown; no changes made. $($_.Exception.Message)"
    }
}
function Next-BootNumber {
    for ($n = 0xA000; $n -le 0xA0FF; $n++) {
        $name = "Boot{0:X4}" -f $n
        $entry = Read-Uefi -Name $name
        if (-not $entry.Found -and $entry.Error -eq 203) { return [uint16]$n }
    }
    throw "No free AI OS Boot#### slot found."
}
function ReadOnly-Preflight {
    Write-Host "AI OS — WINDOWS USB-FREE UEFI PREFLIGHT" -ForegroundColor Cyan
    Write-Host "Read-only: no ESP, BCD, NVRAM, BitLocker, disk-layout, or boot-order changes."
    $mode = Get-FirmwareMode
    Write-Host "Firmware mode: $mode"
    if ($mode -ne "UEFI") { Write-Warning "Windows is not running in UEFI mode."; return }
    $esps = @(Get-Partition -ErrorAction Stop | Where-Object { ([string]$_.GptType).Trim("{}") -ieq $EspTypeGuid })
    Write-Host "EFI System Partitions detected: $($esps.Count)"
    try {
        if (Confirm-SecureBootUEFI -ErrorAction Stop) { Write-Warning "Secure Boot enabled. Leave it unchanged; unsigned preview loader unsupported." }
        else { Write-Host "Secure Boot: disabled" }
    } catch { Write-Warning "Secure Boot state unknown: $($_.Exception.Message)" }
    Write-Host "Default is read-only. Use -Install or -Remove only for an explicit action."
}

if ($SelfTest) {
    $b = Build-LoadOption -PartitionNumber 2 -StartLba 2048 -SizeLba 65536 -PartitionGuid ([Guid]"01234567-89ab-cdef-0123-456789abcdef") -Path $EfiPath
    $desc = [Text.Encoding]::Unicode.GetByteCount(("AI OS (Internal Disk)" + [char]0))
    if ([BitConverter]::ToUInt32($b, 0) -ne 1 -or [BitConverter]::ToUInt16($b, 4) -ne ($b.Length - 6 - $desc)) { throw "EFI_LOAD_OPTION self-test failed." }
    $o = Encode-BootOrder -Numbers ([uint16[]](1, 0xA000, 0xFFFF))
    $d = Decode-BootOrder -Data $o
    if ($d.Length -ne 3 -or $d[1] -ne 0xA000) { throw "BootOrder self-test failed." }
    $concurrent = Encode-BootOrder -Numbers ([uint16[]](1, 0xA000, 2, 3))
    $withoutPocketPc = Remove-BootNumberFromOrder -Data $concurrent -Number ([uint16]0xA000)
    $preserved = @(Decode-BootOrder -Data $withoutPocketPc)
    if ($preserved.Length -ne 3 -or $preserved[0] -ne 1 -or $preserved[1] -ne 2 -or $preserved[2] -ne 3) {
        throw "BootOrder rollback preservation self-test failed."
    }
    $restoredBytes = Add-BootNumberToOrder -Data $withoutPocketPc -Number ([uint16]0xA000)
    $restored = @(Decode-BootOrder -Data $restoredBytes)
    if ($restored.Length -ne 4 -or $restored[0] -ne 1 -or $restored[1] -ne 2 -or $restored[2] -ne 3 -or $restored[3] -ne 0xA000) {
        throw "BootOrder restoration preservation self-test failed."
    }
    if ($null -ne (Add-BootNumberToOrder -Data $concurrent -Number ([uint16]0xA000))) {
        throw "BootOrder duplicate-entry self-test failed."
    }
    $single = Encode-BootOrder -Numbers ([uint16[]](0xA000))
    $emptyGuard = $false
    try { $null = Remove-BootNumberFromOrder -Data $single -Number ([uint16]0xA000) }
    catch { $emptyGuard = $_.Exception.Message -like "Removing this entry would leave BootOrder empty*" }
    if (-not $emptyGuard) { throw "BootOrder empty guard self-test failed." }
    Write-Host "UEFI serializer, single-entry guard, concurrent rollback, and restoration self-tests passed; no machine settings changed."
    exit 0
}

if (-not $Install -and -not $Remove) { ReadOnly-Preflight; exit 0 }
if (-not (Test-Admin)) { throw "Run -Install or -Remove from elevated PowerShell." }

if ($Remove) {
    if (-not (Test-Path -LiteralPath $StatePath -PathType Leaf)) { throw "No AI OS UEFI state exists. Nothing removed." }
    $state = Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json
    if ($state.SchemaVersion -ne 1 -or $state.Status -notin @("Installed", "RecoveryRequired") -or $state.BootVariable -notmatch "^Boot[0-9A-F]{4}$" -or $state.EfiPath -cne $EfiPath) { throw "AI OS UEFI state invalid." }
    $typed = Read-Host "Remove only recorded AI OS entry and unchanged loader? Type REMOVE"
    if ($typed -cne "REMOVE") { Write-Host "Cancelled."; exit 0 }
    $esp = $null
    try {
        Enable-UefiPrivilege
        $esp = Mount-SystemEsp
        if ($esp.Guid.ToString("D") -ine [string]$state.EspGuid) { throw "Current system ESP differs from recorded ESP." }
        $boot = Read-Uefi -Name ([string]$state.BootVariable)
        if ($boot.Found -and (Hash-Bytes $boot.Data) -cne [string]$state.OptionHash) { throw "Boot entry hash differs; refusing to remove an unrelated entry." }
        $order = Read-Uefi -Name "BootOrder"
        if (-not $order.Found) { throw "Could not read BootOrder." }
        $old = $order.Data
        $number = [uint16]([Convert]::ToInt32(([string]$state.BootVariable).Substring(4), 16))
        $next = Remove-BootNumberFromOrder -Data $old -Number $number
        if ($null -ne $next) {
            Write-Uefi -Name "BootOrder" -Data $next -Attributes ([uint32]$order.Attributes)
        }
        if ($boot.Found) {
            try { Write-Uefi -Name ([string]$state.BootVariable) -Data $null -Attributes ([uint32]0) }
            catch {
                $deleteError = $_
                try {
                    $currentBoot = Read-Uefi -Name ([string]$state.BootVariable)
                    if ($currentBoot.Found -and (Hash-Bytes $currentBoot.Data) -ceq [string]$state.OptionHash) {
                        $currentOrder = Read-Uefi -Name "BootOrder"
                        if (-not $currentOrder.Found) { throw "Could not read BootOrder while restoring the removed entry." }
                        $restore = Add-BootNumberToOrder -Data $currentOrder.Data -Number $number
                        if ($null -ne $restore) {
                            Write-Uefi -Name "BootOrder" -Data $restore -Attributes ([uint32]$currentOrder.Attributes)
                        }
                        $verify = Read-Uefi -Name "BootOrder"
                        if (-not $verify.Found -or (@(Decode-BootOrder -Data $verify.Data) -notcontains $number)) {
                            throw "Could not restore this entry's BootOrder reference."
                        }
                    }
                } catch {
                    throw "Boot entry deletion failed: $($deleteError.Exception.Message). BootOrder recovery failed: $($_.Exception.Message)"
                }
                throw $deleteError.Exception.Message
            }
        }
        $file = Join-Path $esp.Root ($EfiPath.TrimStart("\"))
        if (Test-Path -LiteralPath $file -PathType Leaf) {
            $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($hash -ceq [string]$state.LoaderHash) {
                Remove-Item -LiteralPath $file -Force
                $dir = Split-Path -Parent $file
                if ((Test-Path -LiteralPath $dir) -and @(Get-ChildItem -LiteralPath $dir -Force).Count -eq 0) { Remove-Item -LiteralPath $dir -Force }
            } else { Write-Warning "EFI loader changed since install; leaving it untouched." }
        }
        Remove-Item -LiteralPath $StatePath -Force
        Write-Host "AI OS UEFI entry removed. Windows Boot Manager unchanged." -ForegroundColor Green
    } finally {
    if ($null -ne $tempTarget -and (Test-Path -LiteralPath $tempTarget)) {
        try { Remove-Item -LiteralPath $tempTarget -Force -ErrorAction Stop }
        catch { Write-Warning "Could not remove temporary EFI staging file: $($_.Exception.Message)" }
    }
    if ($null -ne $esp) { Dismount-SystemEsp -Letter $esp.Letter }
}
    exit 0
}

if ([string]::IsNullOrWhiteSpace($IsoPath) -or [string]::IsNullOrWhiteSpace($LoaderPath)) { throw "-Install requires -IsoPath and -LoaderPath." }
Assert-UefiAndSecureBoot
$iso = Get-Item -LiteralPath $IsoPath -ErrorAction Stop
if ($iso.PSIsContainer -or $iso.Extension -ine ".iso" -or $iso.Length -le 0) { throw "IsoPath must be a non-empty ISO file." }
$root = [IO.Path]::GetPathRoot($iso.FullName)
if ($iso.FullName -ine (Join-Path $root $ExpectedIso)) { throw "Place the ISO at $(Join-Path $root $ExpectedIso); the EFI loader searches that exact path." }
$vol = [IO.DriveInfo]::new($root)
if (-not $vol.IsReady -or $vol.DriveType -ne [IO.DriveType]::Fixed -or $vol.DriveFormat -ine "NTFS") { throw "ISO must be on a ready fixed internal NTFS volume." }
if (-not (Get-Command Get-BitLockerVolume -ErrorAction SilentlyContinue)) { throw "Cannot verify BitLocker; installation blocked." }
$bl = Get-BitLockerVolume -MountPoint $root.TrimEnd("\") -ErrorAction Stop
if ([string]$bl.VolumeStatus -ine "FullyDecrypted" -or [int]$bl.EncryptionPercentage -gt 0) { throw "ISO volume encrypted or not confirmed decrypted. Use unencrypted internal NTFS; do not suspend/decrypt BitLocker." }
$loader = Get-Item -LiteralPath $LoaderPath -ErrorAction Stop
if ($loader.PSIsContainer -or $loader.Extension -ine ".efi" -or $loader.Length -le 0) { throw "LoaderPath must be a non-empty .efi file." }
$loaderHash = Test-EfiFile -Path $loader.FullName
$esps = @(Get-Partition -ErrorAction Stop | Where-Object { ([string]$_.GptType).Trim("{}") -ieq $EspTypeGuid })
if ($esps.Count -eq 0) { throw "No GPT EFI System Partition detected." }
if (Test-Path -LiteralPath $StatePath) { throw "AI OS UEFI state exists; run -Remove first." }

Write-Host "Ready to add one separate AI OS UEFI entry." -ForegroundColor Cyan
Write-Host "ISO: $($iso.FullName)"
Write-Host "Loader: $($loader.FullName)"
Write-Host "The new entry is appended last; Windows Boot Manager remains first/default."
$typed = Read-Host "Type INSTALL to add AI OS UEFI entry"
if ($typed -cne "INSTALL") { Write-Host "Cancelled."; exit 0 }

$esp = $null
$stateSaved = $false
$tempTarget = $null
$loaderMoved = $false
try {
    Enable-UefiPrivilege
    $esp = Mount-SystemEsp
    $target = Join-Path $esp.Root ($EfiPath.TrimStart("\"))
    $directory = Split-Path -Parent $target
    if (Test-Path -LiteralPath $target) { throw "Target EFI loader already exists; refusing overwrite." }
    $tempTarget = Join-Path $directory (".ai-os-grubx64-$([Guid]::NewGuid().ToString('N')).tmp")
    if ([IO.DriveInfo]::new($esp.Root).AvailableFreeSpace -lt ($loader.Length + 1048576)) { throw "Not enough free space on ESP." }
    $order = Read-Uefi -Name "BootOrder"
    if (-not $order.Found) { throw "Could not read BootOrder." }
    $old = $order.Data
    $nums = @(Decode-BootOrder -Data $old)
    $num = Next-BootNumber
    if ($nums -contains $num) { throw "Selected Boot#### already appears in BootOrder." }
    $option = Build-LoadOption -PartitionNumber $esp.PartitionNumber -StartLba $esp.StartLba -SizeLba $esp.SizeLba -PartitionGuid $esp.Guid -Path $EfiPath
    $bootName = "Boot{0:X4}" -f $num
    $next = Encode-BootOrder -Numbers ([uint16[]](@($nums) + @($num)))
    $state = [pscustomobject]@{
        SchemaVersion = 1
        Status = "Pending"
        BootVariable = $bootName
        OptionHash = (Hash-Bytes $option)
        LoaderHash = $loaderHash
        EspGuid = $esp.Guid.ToString("D")
        EfiPath = $EfiPath
        BootOrderOriginal = [Convert]::ToBase64String($old)
        BootOrderAdded = [Convert]::ToBase64String($next)
        BootOrderAttributes = [uint32]$order.Attributes
    }
    Write-State -State $state
    $stateSaved = $true
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
    Copy-Item -LiteralPath $loader.FullName -Destination $tempTarget
    if ((Get-FileHash -LiteralPath $tempTarget -Algorithm SHA256).Hash.ToLowerInvariant() -cne $loaderHash) { throw "EFI loader staging hash mismatch." }
    [IO.File]::Move($tempTarget, $target)
    $loaderMoved = $true
    Write-Uefi -Name $bootName -Data $option -Attributes ([uint32]7)
    Write-Uefi -Name "BootOrder" -Data $next -Attributes ([uint32]$order.Attributes)
    $state.Status = "Installed"
    Write-State -State $state
    Write-Host "Installed $bootName. Use the PC one-time firmware boot menu to select AI OS." -ForegroundColor Green
    Write-Host "Windows Boot Manager remains unchanged and remains ahead of the AI OS entry."
}
catch {
    $cause = $_
    $rollback = New-Object System.Collections.Generic.List[string]
    if ($stateSaved -and $null -ne $state) {
        $bootOrderClean = $false
        $bootEntryRemoved = $false
        $number = [uint16]([Convert]::ToInt32(([string]$state.BootVariable).Substring(4), 16))
        try {
            $curBoot = Read-Uefi -Name ([string]$state.BootVariable)
            if ($curBoot.Found -and (Hash-Bytes $curBoot.Data) -cne [string]$state.OptionHash) {
                throw "Boot#### changed; preserving the unrelated firmware entry and BootOrder."
            }
            $curOrder = Read-Uefi -Name "BootOrder"
            if (-not $curOrder.Found) { throw "BootOrder could not be read during rollback." }
            if (-not $curBoot.Found) {
                if (@(Decode-BootOrder -Data $curOrder.Data) -contains $number) {
                    throw "BootOrder contains the selected number but its Boot#### is absent; preserving firmware state."
                }
                $bootOrderClean = $true
                $bootEntryRemoved = $true
            } else {
                $clean = Remove-BootNumberFromOrder -Data $curOrder.Data -Number $number
                if ($null -ne $clean) { Write-Uefi -Name "BootOrder" -Data $clean -Attributes ([uint32]$curOrder.Attributes) }
                $verify = Read-Uefi -Name "BootOrder"
                if (-not $verify.Found -or (@(Decode-BootOrder -Data $verify.Data) -contains $number)) {
                    throw "AI OS entry remains in BootOrder after rollback."
                }
                $bootOrderClean = $true
            }
        } catch { $rollback.Add("BootOrder/Boot####: $($_.Exception.Message)") | Out-Null }
        if ($bootOrderClean -and -not $bootEntryRemoved) {
            try {
                $curBoot = Read-Uefi -Name ([string]$state.BootVariable)
                if (-not $curBoot.Found -or (Hash-Bytes $curBoot.Data) -cne [string]$state.OptionHash) {
                    throw "Boot#### changed during rollback; refusing to delete it."
                }
                Write-Uefi -Name ([string]$state.BootVariable) -Data $null -Attributes ([uint32]0)
                $bootEntryRemoved = $true
            } catch { $rollback.Add("Boot####: $($_.Exception.Message)") | Out-Null }
        }
        if ($loaderMoved -and $bootEntryRemoved -and $null -ne $esp) {
            try {
                $file = Join-Path $esp.Root ($EfiPath.TrimStart("\"))
                if ((Test-Path -LiteralPath $file) -and (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $loaderHash) {
                    Remove-Item -LiteralPath $file -Force
                    $dir = Split-Path -Parent $file
                    if ((Test-Path -LiteralPath $dir) -and @(Get-ChildItem -LiteralPath $dir -Force).Count -eq 0) { Remove-Item -LiteralPath $dir -Force }
                }
            } catch { $rollback.Add("EFI file: $($_.Exception.Message)") | Out-Null }
        }
        if ($rollback.Count -eq 0) { Remove-Item -LiteralPath $StatePath -Force -ErrorAction SilentlyContinue }
        else { $state.Status = "RecoveryRequired"; try { Write-State -State $state } catch {} }
    }
    $message = "AI OS UEFI install failed: $($cause.Exception.Message)"
    if ($rollback.Count -gt 0) { $message += " Rollback attention: " + ($rollback -join "; ") }
    throw $message
}
finally { if ($null -ne $esp) { Dismount-SystemEsp -Letter $esp.Letter } }
