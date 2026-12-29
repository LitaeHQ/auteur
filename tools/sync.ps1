<#
.SYNOPSIS
  Installs Auteur.asi into the game's mods folder, beside ViceHook, and sets up the capture helper.

.DESCRIPTION
  A release brings both programs ready made in prebuilt\ and needs no compiler. In a clone of the repository they are
  built first (addon\build.bat, capture\build.bat). Auteur.asi goes into the folder that holds ViceHook.dll, and a
  running game is asked to reload its plugins. Nothing else in the game folder is touched.
  Works in PowerShell 7 and in the Windows PowerShell 5.1 every Windows has.

.PARAMETER GameDir
  The folder with the mods folder in it (for Tequila, the one with tequila.exe), or that mods folder. Remembered after the
  first run. Found by itself when the game is running.

.PARAMETER RemoveAddon
  Take Auteur.asi out of the mods folder instead of installing it.

.PARAMETER Force
  Install even when what is installed is already this build.

.PARAMETER Prebuilt
  Install the addon and capture helper from prebuilt\ (a release has it) without compiling. Chosen by itself when
  that folder is there and the addon cannot be built here: no Visual C++, or no ViceHook SDK (a release has none).

.PARAMETER NoReload
  Don't ask a running game to reload its plugins.
#>
[CmdletBinding()]
param(
    [string]$GameDir,
    [switch]$RemoveAddon,
    [switch]$Force,
    [switch]$Prebuilt,
    [switch]$NoReload
)
$ErrorActionPreference = 'Stop'
if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
    throw "This computer's rules let PowerShell run in $($ExecutionContext.SessionState.LanguageMode) mode only, in which this script cannot work. Whoever manages the computer can allow it. By hand: copy prebuilt\Auteur.asi beside mods\ViceHook.dll and prebuilt\auteur-capture.exe into capture\build."
}
$Root = Split-Path -Parent $PSScriptRoot
# Opened inside the zip, Windows unpacks only the file that was clicked.
if (-not $RemoveAddon -and -not (Test-Path -LiteralPath (Join-Path $Root 'prebuilt')) -and -not (Test-Path -LiteralPath (Join-Path $Root 'addon'))) {
    throw "$Root holds only a part of Auteur. Unpack the whole zip into a folder first, then run this from there."
}
$LocalFile = Join-Path $Root 'auteur.local.json'

function Say($text) { Write-Host $text }
# (Not Get-FileHash: Windows PowerShell cannot load it when it is started from a program that runs in PowerShell 7.)
function Sha($path) {
    $sha = [Security.Cryptography.SHA256]::Create()
    $file = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite, Delete')
    try { -join ($sha.ComputeHash($file) | ForEach-Object { $_.ToString('x2') }) } finally { $file.Dispose(); $sha.Dispose() }
}
# Read and written as UTF-8 without a byte order mark. Windows PowerShell's own cmdlets would read a folder name with an
# accent as other letters, and write a mark that Node's JSON.parse refuses.
function Read-Json($path) { if (Test-Path -LiteralPath $path) { [IO.File]::ReadAllText($path) | ConvertFrom-Json } else { $null } }
function Write-Json($path, $value) { [IO.File]::WriteAllText($path, ($value | ConvertTo-Json -Depth 6) + "`n") }
# Whether this user may make files in a folder. Windows says that only when it is tried.
function Test-Write($dir) {
    $f = Join-Path $dir "auteur-write-$PID.tmp"
    try { [IO.File]::Create($f).Dispose(); [IO.File]::Delete($f); $true } catch { $false }
}
# A program's output and exit code. (Windows PowerShell turns a program's stderr into errors when they stop the script.)
function Invoke-Native([scriptblock]$Block) {
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { $out = & $Block 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $old }
    [pscustomobject]@{ Code = $LASTEXITCODE; Out = @($out) }
}

# ---- 1. The game's mods folder ----------------------------------------------------------------
function Find-ModsDir($game) {
    foreach ($sub in 'mods', 'runtime\mods') {
        $m = Join-Path $game $sub
        if (Test-Path -LiteralPath (Join-Path $m 'ViceHook.dll')) { return $m }
    }
    # Taking Auteur out must still work after ViceHook itself is gone.
    if ($RemoveAddon) {
        foreach ($sub in 'mods', 'runtime\mods') {
            $m = Join-Path $game $sub
            if (Test-Path -LiteralPath (Join-Path $m 'Auteur.asi')) { return $m }
        }
    }
    $null
}
try { $local = Read-Json $LocalFile } catch { throw "auteur.local.json is not valid JSON ($($_.Exception.Message)). Correct it or delete it, then run this again." }
if (-not $GameDir -and $local -and $local.gameDir) { $GameDir = $local.gameDir }
if (-not $GameDir) {
    # A running game: the process that has the mods folder beside (or under) its program.
    foreach ($p in Get-Process -ErrorAction SilentlyContinue) {
        try { $exe = $p.Path } catch { $exe = $null }
        if (-not $exe) { continue }
        $dir = Split-Path -Parent $exe
        foreach ($candidate in $dir, (Split-Path -Parent $dir)) {
            if ($candidate -and (Find-ModsDir $candidate)) { $GameDir = $candidate; break }
        }
        if ($GameDir) { break }
    }
}
if (-not $GameDir) { throw "Where is the game? Start it (it is found while it runs), or pass -GameDir <the folder with the mods folder, e.g. the one with tequila.exe>." }
# A quote at the end is what a Windows command line makes of "C:\My Game\".
$GameDir = $GameDir.Trim('"', ' ')
if (-not (Test-Path -LiteralPath $GameDir -PathType Container)) { throw "There is no folder $GameDir. Pass -GameDir <the folder with the mods folder, e.g. the one with tequila.exe>." }
$GameDir = (Resolve-Path -LiteralPath $GameDir).ProviderPath.TrimEnd('\')
if ((Split-Path -Leaf $GameDir) -eq 'mods' -and -not (Find-ModsDir $GameDir)) { $GameDir = Split-Path -Parent $GameDir }
$Mods = Find-ModsDir $GameDir
if (-not $Mods) { throw "No mods\ViceHook.dll under $GameDir. Install ViceHook there first, then run this again." }
if (-not $local -or $local.gameDir -ne $GameDir) {
    # Only this one setting: what else somebody wrote in the file stays.
    $keep = [ordered]@{ gameDir = $GameDir }
    if ($local) { foreach ($p in $local.PSObject.Properties) { if ($p.Name -ne 'gameDir') { $keep[$p.Name] = $p.Value } } }
    try { Write-Json $LocalFile $keep } catch {
        throw "$LocalFile could not be written: $($_.Exception.Message) Auteur keeps its settings, pictures and downloads in its own folder. Move it to a folder of yours (not Program Files), or take the read-only mark off that file, then run this again. Nothing was changed in the game."
    }
}
Say "Game: $GameDir"

function Request-Reload {
    if ($NoReload) { return }
    # Only reload if the actual game process (not a launcher) is running, or the live pipe answers.
    $pipeAlive = $false
    try {
        $pipe = if ($env:AUTEUR_PIPE) { $env:AUTEUR_PIPE -replace '^.*[\\/]', '' } else { 'auteur' }
        # Windows has a list of its pipes. A call to one that is not there turns in a circle until its time is over.
        foreach ($wait in 50, 50, 50, 0) {
            $listed = try { [IO.Directory]::GetFiles('\\.\pipe\') -contains "\\.\pipe\$pipe" } catch { $true }
            if ($listed) {
                $p = New-Object System.IO.Pipes.NamedPipeClientStream('.', $pipe, [System.IO.Pipes.PipeDirection]::InOut)
                try { $p.Connect(150); $pipeAlive = $true } finally { $p.Dispose() }
                break
            }
            if ($wait) { Start-Sleep -Milliseconds $wait }
        }
    } catch { $pipeAlive = $false }
    # Which programs run is asked only when the pipe does not tell.
    $running = $pipeAlive
    if (-not $running) {
        # To ask Windows where a program lies takes long, for some hundreds of them: only those named as one in the game's folder.
        $names = $null
        try { $names = [Collections.Generic.HashSet[string]]::new([string[]]@([IO.Directory]::GetFiles($GameDir, '*.exe', 'AllDirectories') | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_) }), [StringComparer]::OrdinalIgnoreCase) } catch { }
        foreach ($q in [Diagnostics.Process]::GetProcesses()) {
            try {
                if ($null -ne $names -and -not $names.Contains($q.ProcessName)) { continue }
                if ($q.MainModule.FileName.StartsWith("$GameDir\", [StringComparison]::OrdinalIgnoreCase) -and
                    $q.MainWindowHandle -ne 0 -and $q.ProcessName -notmatch 'launcher') { $running = $true; break }
            } catch { }   # one of Windows' own, or gone meanwhile
        }
    }
    if (-not $running) { Say "The game isn't running (launcher excluded): the new files load at its next start."; return }
    if ($pipeAlive -and (Get-Command node -ErrorAction SilentlyContinue)) {
        [string[]]$options = if ($RemoveAddon) { @('--remove') } else { @() }   # typed: a lone word would be passed letter by letter
        $r = Invoke-Native { & node (Join-Path $Root 'tools\reload.mjs') $Mods @options }
        if ($r.Code -eq 0) { Say "Auteur reload requested. $($r.Out -join ' ')"; return }
        Say ($r.Out -join ' ')
    }
    Say "Live reload unconfirmed. Press Insert in the game to reload plugins, or restart the game."
}

$addonTarget = Join-Path $Mods 'Auteur.asi'
# Runs one change to the installed addon and says what to do when Windows refuses it.
function Update-Addon([scriptblock]$Change) {
    try { & $Change } catch {
        $why = $_.Exception.Message
        if (-not (Test-Write $Mods)) { throw "You may not write to $Mods ($why). Open a terminal as administrator and run this again, or give your user the right to change that folder (its Properties, Security). Nothing was changed in the game." }
        throw "$addonTarget could not be changed: $why Close the game, then run this again."
    }
}

# ---- Taking it out ----------------------------------------------------------------------------
if ($RemoveAddon) {
    if (Test-Path -LiteralPath $addonTarget) {
        Update-Addon { Remove-Item -LiteralPath $addonTarget -Force }
        Say "Auteur.asi removed."
        Request-Reload
    } else { Say "Auteur.asi is not installed." }
    return
}

# ---- 2. The addon -----------------------------------------------------------------------------
# A release brings both programs ready made (tools\pack-release.ps1), with their SHA-256 sums.
$pre = Join-Path $Root 'prebuilt'
$manifest = Read-Json (Join-Path $pre 'manifest.json')
function Test-Compiler {
    if (Get-Command cl.exe -ErrorAction SilentlyContinue) { return $true }
    if (-not ${env:ProgramFiles(x86)}) { return $false }
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path -LiteralPath $vswhere)) { return $false }
    [bool](& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath)
}
$again = 'Unpack the release again.'
if (-not $manifest -and (Test-Path -LiteralPath $pre)) { throw "prebuilt\manifest.json is missing. $again" }
if ($Prebuilt -and -not $manifest) { throw "No prebuilt\manifest.json here: -Prebuilt needs a release (auteur-<version>-win64.zip)." }
$compiler = Test-Compiler
$sdk = if ($env:VICEHOOK_SDK) { $env:VICEHOOK_SDK } else { Join-Path $Root 'upstream\vicehook\sdk' }
$usePrebuilt = $Prebuilt -or ($manifest -and (-not $compiler -or -not (Test-Path -LiteralPath (Join-Path $sdk 'inc\main.h'))))
if ($usePrebuilt) {
    # Every file is checked before the first one is copied: a damaged download changes nothing.
    foreach ($name in 'Auteur.asi', 'auteur-capture.exe') {
        $file = Join-Path $pre $name
        if (-not $manifest.files.$name) { throw "prebuilt\manifest.json names no $name. $again" }
        if (-not (Test-Path -LiteralPath $file)) { throw "prebuilt\$name is missing (an antivirus may have taken it away). $again" }
        if ((Sha $file) -ne $manifest.files.$name) { throw "prebuilt\$name is not the file the release was made with. $again" }
    }
    $Addon = Join-Path $pre 'Auteur.asi'
    $why = if ($Prebuilt) { 'asked for with -Prebuilt' } elseif (-not $compiler) { 'no Visual C++ on this machine, and none is needed' } else { 'a release has no SDK to build with' }
    Say "Using the prebuilt addon of Auteur $($manifest.version) (ViceHook SDK $($manifest.vicehookSdk)): $why."
} elseif (-not $compiler) {
    throw "This machine has no Visual C++ to build the addon with. Install the Build Tools with 'Desktop development with C++', or use a release (auteur-<version>-win64.zip), which brings the addon ready made."
} else {
    Say "Building Auteur.asi..."
    $r = Invoke-Native { & cmd.exe /d /c "`"$(Join-Path $Root 'addon\build.bat')`" < NUL" }
    if ($r.Code -ne 0) { throw "The addon didn't build:`n$($r.Out -join "`n")" }
    $Addon = Join-Path $Root 'addon\build\Auteur.asi'
}
$there = Test-Path -LiteralPath $addonTarget
if ($Force -or -not $there -or (Sha $addonTarget) -ne (Sha $Addon)) {
    Update-Addon { Copy-Item -LiteralPath $Addon -Destination $addonTarget -Force }
    Say $(if ($there) { 'Installed Auteur.asi over the one that was there.' } else { 'Installed Auteur.asi.' })
    Request-Reload
} else { Say "Auteur.asi is up to date. Nothing changed." }

# ---- 3. The capture helper ---------------------------------------------------------------------
# Pictures, clips and sound of the game window come from a small program of their own (capture\). Without it the
# language falls back to the slower PowerShell screenshot and has no video or sound: worth saying, not worth failing.
function Install-Capture {
    $exe = Join-Path $Root 'capture\build\auteur-capture.exe'
    if ($usePrebuilt) {
        $from = Join-Path $pre 'auteur-capture.exe'
        New-Item -ItemType Directory -Force (Split-Path -Parent $exe) | Out-Null
        Get-ChildItem -LiteralPath (Split-Path -Parent $exe) -Filter 'auteur-capture.old-*.exe' | Remove-Item -Force -ErrorAction SilentlyContinue
        if ((Test-Path -LiteralPath $exe) -and (Sha $exe) -eq (Sha $from)) { Say 'Capture helper is up to date.'; return }
        try {
            # Windows lets a running program be renamed but not overwritten. An agent's session that has the old helper
            # open goes on with it; the next session starts the new one.
            if (Test-Path -LiteralPath $exe) { Rename-Item -LiteralPath $exe -NewName "auteur-capture.old-$PID.exe" }
            Copy-Item -LiteralPath $from -Destination $exe -Force
            Get-ChildItem -LiteralPath (Split-Path -Parent $exe) -Filter 'auteur-capture.old-*.exe' | Remove-Item -Force -ErrorAction SilentlyContinue
            Say 'Capture helper ready.'
        } catch { Say "The capture helper could not be replaced: $($_.Exception.Message) End the agent sessions that use Auteur, then run this again." }
        return
    }
    $capture = Join-Path $Root 'capture\build.bat'
    if (-not (Test-Path -LiteralPath $capture)) { return }
    $newest = (Get-ChildItem -LiteralPath (Join-Path $Root 'capture') -Recurse -File | Where-Object { $_.FullName -notmatch '\\build\\' } | Measure-Object LastWriteTimeUtc -Maximum).Maximum
    if (-not $Force -and (Test-Path -LiteralPath $exe) -and (Get-Item -LiteralPath $exe).LastWriteTimeUtc -ge $newest) { Say 'Capture helper is up to date.'; return }
    Say "Building the capture helper..."
    $r = Invoke-Native { & cmd.exe /d /c "`"$capture`" < NUL" }
    if ($r.Code -ne 0) { Say "The capture helper didn't build (stills fall back to the slower path; no clips or sound):`n$($r.Out | Select-Object -Last 5 | Out-String)" }
    else { Say "Capture helper ready." }
}
Install-Capture

# ---- 4. Node ------------------------------------------------------------------------------------
# Installing works without Node, using Auteur does not: an agent starts the server with it. Better said here than found
# out from a client that only says "failed to connect".
$nodeReady = $false
$need = 'Node.js 22.13 or newer (https://nodejs.org)'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Say "`nOne thing is missing: Node.js was not found. Agents start Auteur with it. Install $need, open a new terminal and go on with docs\install.md."
} else {
    $r = Invoke-Native { & node -p process.versions.node }
    $v = $null
    if ($r.Code -eq 0 -and [version]::TryParse("$($r.Out | Select-Object -Last 1)", [ref]$v) -and $v -lt [version]'22.13') {
        Say "`nNode.js $v is too old for Auteur. Install $need, open a new terminal and go on with docs\install.md."
    } elseif ($v) { $nodeReady = $true }
}

# ---- 5. What is still wrong ---------------------------------------------------------------------
$check = Join-Path $Root 'tools\check-install.mjs'
if ($nodeReady -and (Test-Path -LiteralPath $check)) {
    $r = Invoke-Native { & node $check --brief }
    if ($r.Code -ne 0) { Say "`nStill to do:" }
    Say ($r.Out -join "`n")
    $global:LASTEXITCODE = 0   # the install itself went well
}
