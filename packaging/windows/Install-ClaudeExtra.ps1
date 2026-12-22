<#
.SYNOPSIS
  Installs Claude Desktop Extra (the patched portable Windows build) for the
  current user, and manages its profile shortcuts.

.DESCRIPTION
  Unpacks app.zip (or copies the app\ folder) next to this script to the
  install folder and adds Start Menu shortcuts. No administrator rights are
  needed and nothing outside the current user's profile is changed.

  Run it from the unzipped folder:
    .\Install.cmd                       install or update
    .\Install.cmd -Profile work         add a "Claude (work)" shortcut
    .\Install.cmd -RemoveProfile work   remove that shortcut (its data stays)
    .\Install.cmd -Desktop              also put the shortcut on the desktop
    .\Install.cmd -Uninstall            remove the app and its shortcuts
    .\Install.cmd -ShareOfficialData    "Claude (Extra)" opens the official
                                        Microsoft Store Claude app's data
    .\Install.cmd -SeparateData         "Claude (Extra)" back to its own data

  Each profile is a separate Claude with its own sign-in, settings and Claude
  Code configuration (%APPDATA%\Claude-<name>, %USERPROFILE%\.claude-<name>).
  The default profile uses the same folders as the official Claude app.

  The official Claude app from Anthropic's installer (MSIX) keeps its data
  in %LOCALAPPDATA%\Claude-Data\claude_<id> instead. -ShareOfficialData
  links %APPDATA%\Claude-official to that folder and points the
  "Claude (Extra)" shortcut at profile "official", so the Extra shows the
  same local sessions, projects and scheduled tasks. Only one of the two
  apps can have the folder open at a time: the second one quits at start.

.LINK
  https://github.com/patrickjaja/claude-desktop-extra/blob/master/docs/windows.md
#>
[CmdletBinding()]
param(
  # Not $Profile: that name is PowerShell's own automatic variable.
  [Alias('Profile')][string]$ProfileName,
  [string]$RemoveProfile,
  [switch]$Desktop,
  [switch]$Uninstall,
  [switch]$ShareOfficialData,
  [switch]$SeparateData,
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\Claude Desktop Extra')
)

$ErrorActionPreference = 'Stop'
$AppName = 'Claude Desktop Extra'
$StartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) $AppName
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$Exe = Join-Path $InstallDir 'app\claude.exe'
$NameRe = '^[A-Za-z0-9_-]{1,64}$'
$OfficialLink = Join-Path $env:APPDATA 'Claude-official'

# The official MSIX app's data folder: %LOCALAPPDATA%\Claude-Data\claude_<id>,
# <id> being its package family's publisher id (Packages\Claude_<id>).
function Find-OfficialData {
  $found = @(Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Packages') -Directory -Filter 'Claude_*' -ErrorAction SilentlyContinue |
    ForEach-Object { Join-Path $env:LOCALAPPDATA ('Claude-Data\claude_' + $_.Name.Substring(7)) } |
    Where-Object { Test-Path (Join-Path $_ 'Local State') })
  if ($found.Count -ne 1) {
    throw "Found $($found.Count) data folders of the official Claude app (expected 1 under $env:LOCALAPPDATA\Claude-Data). Start the official app once, then run this again."
  }
  $found[0]
}

# True when the asar's .vite/build/index.pre.js carries the Extra's profile
# module (every Windows build injects it there). Reads only the asar header
# and that one file, not the whole archive.
function Test-ExtraAsar([string]$Asar) {
  if (-not (Test-Path $Asar)) { return $false }
  $fs = [System.IO.File]::OpenRead($Asar)
  try {
    $br = New-Object System.IO.BinaryReader($fs)
    [void]$br.ReadUInt32(); $headerSize = $br.ReadUInt32(); [void]$br.ReadUInt32(); $jsonLen = $br.ReadUInt32()
    $header = [System.Text.Encoding]::UTF8.GetString($br.ReadBytes([int]$jsonLen)) | ConvertFrom-Json
    $entry = $header.files.'.vite'.files.build.files.'index.pre.js'
    if (-not $entry -or $entry.unpacked) { return $false }
    [void]$fs.Seek(8 + [int64]$headerSize + [int64]$entry.offset, 'Begin')
    $text = [System.Text.Encoding]::UTF8.GetString($br.ReadBytes([int]$entry.size))
    return $text.Contains('__cdbWinProfileDir')
  } catch { return $false } finally { $fs.Dispose() }
}

# True when %APPDATA%\Claude-official is our link (shared mode is on).
function Test-SharedMode {
  $i = Get-Item $OfficialLink -Force -ErrorAction SilentlyContinue
  $i -and $i.LinkType -eq 'Junction'
}

function Test-ProfileName([string]$Name) {
  if ($Name -notmatch $NameRe -or $Name -eq 'default') {
    throw "Invalid profile name '$Name': use letters, digits, '-' and '_' ('default' is reserved)."
  }
}

function New-Shortcut([string]$Path, [string]$Arguments, [string]$Description) {
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut($Path)
  $lnk.TargetPath = $Exe
  $lnk.Arguments = $Arguments
  $lnk.WorkingDirectory = Split-Path $Exe
  $lnk.IconLocation = "$Exe,0"
  $lnk.Description = $Description
  $lnk.Save()
}

function Get-ShortcutNames([string]$ProfileName) {
  if ($ProfileName) { "Claude ($ProfileName).lnk" } else { 'Claude (Extra).lnk' }
}

function Add-Shortcuts([string]$ProfileName) {
  New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
  $name = Get-ShortcutNames $ProfileName
  $arguments = if ($ProfileName) { "--profile=$ProfileName" } elseif (Test-SharedMode) { '--profile=official' } else { '' }
  $desc = if ($ProfileName) { "Claude, profile $ProfileName" }
    elseif (Test-SharedMode) { 'Claude (claude-desktop-extra build) on the official Claude app data' }
    else { 'Claude (claude-desktop-extra build)' }
  New-Shortcut (Join-Path $StartMenuDir $name) $arguments $desc
  if ($Desktop) { New-Shortcut (Join-Path $DesktopDir $name) $arguments $desc }
  Write-Host "  Shortcut: Start Menu > $AppName > $($name -replace '\.lnk$','')"
}

function Stop-IfRunning {
  $running = Get-Process -Name claude -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path -ieq $Exe }
  if ($running) {
    throw "Claude Desktop Extra is running from $InstallDir. Quit it (tray icon > Quit) and run this again."
  }
}

# Ends what the closed app left running from its own folder. Chrome keeps
# resources\chrome-native-host.exe alive (and starts it again) for the browser
# extension, and Windows locks the file of a running program. Matched by path,
# so the official app's copies are never touched.
function Stop-Helpers {
  $prefix = (Join-Path $InstallDir 'app') + '\'
  $helpers = @(Get-Process -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path -ine $Exe -and $_.Path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) })
  foreach ($p in $helpers) {
    # Gone already, or not ours to end: the folder move decides.
    try { $p.Kill(); [void]$p.WaitForExit(2000) } catch { }
  }
}

# Moves the installed app\ to app.old, or throws with app\ untouched. A folder
# moves whole or not at all, so a file in use cannot leave half an app behind;
# and once it has moved, Chrome finds no helper to start again.
function Move-AppAside {
  $dest = Join-Path $InstallDir 'app'
  $old = Join-Path $InstallDir 'app.old'
  if (Test-Path $old) { Remove-Item -Recurse -Force $old }
  if (-not (Test-Path $dest)) { return }
  for ($try = 1; ; $try++) {
    Stop-IfRunning
    Stop-Helpers
    try { [System.IO.Directory]::Move($dest, $old); return }
    catch {
      if ($try -ge 20) {
        throw "Cannot replace $dest because a file in it is in use: $($_.Exception.InnerException.Message) Nothing was changed. Close Chrome and any window open in that folder, then run this again."
      }
      Start-Sleep -Milliseconds 250
    }
  }
}

# The replaced app is only leftovers by now: a file still in use there must not
# fail an install that is done. The next run clears it.
function Remove-OldApp {
  $old = Join-Path $InstallDir 'app.old'
  if (-not (Test-Path $old)) { return }
  try { Remove-Item -Recurse -Force $old }
  catch { Write-Warning "Could not remove all of $old (a file is in use). It is safe to delete." }
}

# An install cut off between its two moves left app.old and no app\: put it back.
function Restore-InterruptedInstall {
  $dest = Join-Path $InstallDir 'app'
  $old = Join-Path $InstallDir 'app.old'
  if ((Test-Path (Join-Path $old 'claude.exe')) -and -not (Test-Path $dest)) { [System.IO.Directory]::Move($old, $dest) }
}

if ($Uninstall) {
  Stop-IfRunning
  # First, so that a file in use stops the uninstall before it removes anything.
  if (Test-Path $InstallDir) { Move-AppAside }
  # The shared-data link goes (link only, never what it points to).
  if (Test-SharedMode) { (Get-Item $OfficialLink -Force).Delete() }
  if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
  if (Test-Path $StartMenuDir) { Remove-Item -Recurse -Force $StartMenuDir }
  Get-ChildItem -Path $DesktopDir -Filter 'Claude (*).lnk' -ErrorAction SilentlyContinue | ForEach-Object {
    $t = (New-Object -ComObject WScript.Shell).CreateShortcut($_.FullName).TargetPath
    if ($t -ieq $Exe) { Remove-Item -Force $_.FullName }
  }
  Write-Host "$AppName removed. Your data (%APPDATA%\Claude*, %USERPROFILE%\.claude*) was left in place."
  return
}

if ($RemoveProfile) {
  Test-ProfileName $RemoveProfile
  $name = Get-ShortcutNames $RemoveProfile
  foreach ($dir in @($StartMenuDir, $DesktopDir)) {
    $p = Join-Path $dir $name
    if (Test-Path $p) { Remove-Item -Force $p }
  }
  Write-Host "Removed the shortcut for profile '$RemoveProfile'."
  Write-Host "Its data is kept: $env:APPDATA\Claude-$RemoveProfile and $env:USERPROFILE\.claude-$RemoveProfile"
  return
}

if ($ProfileName) { Test-ProfileName $ProfileName }
if ($ShareOfficialData -and $SeparateData) { throw '-ShareOfficialData and -SeparateData exclude each other.' }

if ($ShareOfficialData) {
  $target = Find-OfficialData
  $item = Get-Item $OfficialLink -Force -ErrorAction SilentlyContinue
  if ($item -and -not ($item.LinkType -eq 'Junction' -and @($item.Target) -contains $target)) {
    throw "$OfficialLink already exists and is not a link to $target; it was left alone."
  }
  if (-not $item) { New-Item -ItemType Junction -Path $OfficialLink -Target $target | Out-Null }
  Write-Host "  Linked $OfficialLink -> $target"
}
if ($SeparateData -and (Test-SharedMode)) {
  # Removes the link only; the official app's data is not touched.
  (Get-Item $OfficialLink -Force).Delete()
  Write-Host "  Removed the link $OfficialLink (the official app's data is untouched)"
}

# Install or update the app when this script sits next to app.zip (the
# release download) or an app\ folder (an unpacked one).
$SourceZip = Join-Path $PSScriptRoot 'app.zip'
$SourceDir = Join-Path $PSScriptRoot 'app'
$HasZip = Test-Path $SourceZip
if ($HasZip -or (Test-Path (Join-Path $SourceDir 'claude.exe'))) {
  Stop-IfRunning
  Write-Host "Installing $AppName to $InstallDir"
  # A zip downloaded from the internet marks every file; clear the mark so
  # Windows does not ask about each DLL.
  Get-ChildItem -Recurse -File $PSScriptRoot | Unblock-File
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  $dest = Join-Path $InstallDir 'app'
  $staging = Join-Path $InstallDir 'app.new'
  Restore-InterruptedInstall
  if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }
  if ($HasZip) {
    # Unpacked here rather than by Explorer: the app's deepest paths fit
    # Windows' 260-character limit under this folder, not under any folder.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($SourceZip)
    $longest = 0
    try {
      foreach ($e in $zip.Entries) { if ($e.FullName.Length -gt $longest) { $longest = $e.FullName.Length } }
    } finally { $zip.Dispose() }
    if ($staging.Length + 1 + $longest -ge 260) {
      throw "The install folder path is too long for Windows' 260-character limit: $InstallDir. Use a shorter -InstallDir."
    }
    Write-Host '  Unpacking...'
    [System.IO.Compression.ZipFile]::ExtractToDirectory($SourceZip, $staging)
  } else {
    Copy-Item -Recurse -Force $SourceDir $staging
  }
  if (-not (Test-Path (Join-Path $staging 'claude.exe'))) { throw "claude.exe missing after unpacking to $staging" }
  # Refuse a package whose app.asar is Anthropic's unpatched one: it starts,
  # but as the plain app (no Extra settings, profiles ignored), and it would
  # replace a working install.
  if (-not (Test-ExtraAsar (Join-Path $staging 'resources\app.asar'))) {
    Remove-Item -Recurse -Force $staging
    throw "This package's resources\app.asar has no Extra code (it is Anthropic's unpatched app). Nothing was changed; use a release zip from github.com/stratosjl/claude-desktop-extra or rebuild it."
  }
  try { Move-AppAside } catch { Remove-Item -Recurse -Force $staging; throw }
  try { [System.IO.Directory]::Move($staging, $dest) }
  catch {
    Restore-InterruptedInstall
    throw "Could not put the new app in place: $($_.Exception.Message) The installed version was kept."
  }
  Remove-OldApp
  foreach ($f in @('VERSION.txt', 'README-Windows.txt', 'Install-ClaudeExtra.ps1', 'Install.cmd')) {
    $p = Join-Path $PSScriptRoot $f
    if (Test-Path $p) { Copy-Item -Force $p $InstallDir }
  }
  Add-Shortcuts ''
} elseif (-not (Test-Path $Exe)) {
  throw "No app.zip next to this script and nothing installed in $InstallDir. Run this from the unzipped download."
}

if ($ProfileName) { Add-Shortcuts $ProfileName }
if (($ShareOfficialData -or $SeparateData) -and -not ($HasZip -or (Test-Path (Join-Path $SourceDir 'claude.exe')))) { Add-Shortcuts '' }
if (Test-SharedMode) {
  Write-Host '  "Claude (Extra)" opens the official Claude app''s data: quit one of the two apps before starting the other.'
}

Write-Host ''
Write-Host 'Done. Start Claude from the Start Menu.'
Write-Host 'Custom models: Settings > Extra > Models. More: README-Windows.txt'
