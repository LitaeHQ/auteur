<#
.SYNOPSIS
  Builds Auteur.asi and installs it into the game's mods folder, beside ViceHook.

.DESCRIPTION
  Builds the addon (addon\build.bat), copies Auteur.asi into the folder that holds ViceHook.dll and asks a running
  game to reload its plugins. Nothing else in the game folder is touched.

.PARAMETER GameDir
  The folder with the mods folder in it (for Vodka, the one with vodka.exe). Remembered after the first run. Found by
  itself when the game is running.

.PARAMETER RemoveAddon
  Take Auteur.asi out of the mods folder instead of installing it.

.PARAMETER Force
  Install even when what is installed is already this build.

.PARAMETER NoReload
  Don't ask a running game to reload its plugins.
#>
[CmdletBinding()]
param(
    [string]$GameDir,
    [switch]$RemoveAddon,
    [switch]$Force,
    [switch]$NoReload
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$LocalFile = Join-Path $Root 'auteur.local.json'

function Say($text) { Write-Host $text }
function Sha($path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLower() }
function Read-Json($path) { if (Test-Path -LiteralPath $path) { Get-Content -Raw -LiteralPath $path | ConvertFrom-Json } else { $null } }
function Write-Json($path, $value) {
    New-Item -ItemType Directory -Force (Split-Path -Parent $path) | Out-Null
    $value | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $path -Encoding utf8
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
    $null
}
$local = Read-Json $LocalFile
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
if (-not $GameDir) { throw "Where is the game? Start it (it is found while it runs), or pass -GameDir <the folder with the mods folder, e.g. the one with vodka.exe>." }
$Mods = Find-ModsDir $GameDir
if (-not $Mods) { throw "No mods\ViceHook.dll under $GameDir. Install ViceHook there first, then run this again." }
Write-Json $LocalFile ([ordered]@{ gameDir = (Resolve-Path -LiteralPath $GameDir).Path })
Say "Game: $GameDir"

function Request-Reload {
    if ($NoReload) { return }
    # Only reload if the actual game process (not a launcher) is running, or the live pipe answers.
    $running = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        try {
            $_.Path -and $_.Path.StartsWith($GameDir, [StringComparison]::OrdinalIgnoreCase) -and
            $_.MainWindowHandle -ne 0 -and $_.ProcessName -notmatch 'launcher'
        } catch { $false }
    }
    $pipeAlive = $false
    try {
        $p = New-Object System.IO.Pipes.NamedPipeClientStream('.', 'auteur', [System.IO.Pipes.PipeDirection]::InOut)
        $p.Connect(150)
        $pipeAlive = $true
        $p.Close()
    } catch { $pipeAlive = $false }
    if (-not $running -and -not $pipeAlive) { Say "The game isn't running (launcher excluded): the new files load at its next start."; return }
    if ($pipeAlive -and (Get-Command node -ErrorAction SilentlyContinue)) {
        $options = if ($RemoveAddon) { @('--remove') } else { @() }
        $r = Invoke-Native { & node (Join-Path $Root 'tools\reload.mjs') $Mods @options }
        if ($r.Code -eq 0) { Say "Auteur reload requested. $($r.Out -join ' ')"; return }
        Say ($r.Out -join ' ')
    }
    Say "Live reload unconfirmed. Press Insert in the game to reload plugins, or restart the game."
}

$addonTarget = Join-Path $Mods 'Auteur.asi'

# ---- Taking it out ----------------------------------------------------------------------------
if ($RemoveAddon) {
    if (Test-Path -LiteralPath $addonTarget) {
        Remove-Item -LiteralPath $addonTarget -Force
        Say "Auteur.asi removed."
        Request-Reload
    } else { Say "Auteur.asi is not installed." }
    return
}

# ---- 2. The addon -----------------------------------------------------------------------------
Say "Building Auteur.asi..."
$r = Invoke-Native { & cmd.exe /d /c "`"$(Join-Path $Root 'addon\build.bat')`" < NUL" }
if ($r.Code -ne 0) { throw "The addon didn't build:`n$($r.Out -join "`n")" }
$Addon = Join-Path $Root 'addon\build\Auteur.asi'
if ($Force -or -not (Test-Path -LiteralPath $addonTarget) -or (Sha $addonTarget) -ne (Sha $Addon)) {
    Copy-Item -LiteralPath $Addon -Destination $addonTarget -Force
    Say "Installed Auteur.asi."
    Request-Reload
} else { Say "Auteur.asi is up to date. Nothing changed." }

# ---- 3. The capture helper ---------------------------------------------------------------------
# Pictures, clips and sound of the game window come from a small program of their own (capture\). Without it the
# language falls back to the slower PowerShell screenshot and has no video or sound: worth saying, not worth failing.
$capture = Join-Path $Root 'capture\build.bat'
if (Test-Path -LiteralPath $capture) {
    Say "Building the capture helper..."
    $r = Invoke-Native { & cmd.exe /d /c "`"$capture`" < NUL" }
    if ($r.Code -ne 0) { Say "The capture helper didn't build (stills fall back to the slower path; no clips or sound):`n$($r.Out | Select-Object -Last 5 | Out-String)" }
    else { Say "Capture helper ready." }
}
