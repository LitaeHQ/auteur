<#
.SYNOPSIS
  Packs a ready-to-run Auteur: everything a machine without Visual Studio or git needs.

.DESCRIPTION
  Builds the addon and the capture helper, then writes build\release\auteur-<version>-win64.zip with the repository's
  own files (never ignored ones: no local settings, notes, game data or pictures), ViceHook's natives database and
  licence, and prebuilt\ with Auteur.asi, auteur-capture.exe and a manifest of their SHA-256 sums. In the unpacked
  folder, tools\sync.ps1 installs from prebuilt\. Publishing the file is up to you.

  It stops when a program needs something a clean Windows does not have, or when a file holds this computer's user
  folder or the email address git commits with. tools\check\check-release.mjs then installs the zip the way a newcomer does.

.PARAMETER NoBuild
  Pack the programs that are already built. They must be newer than their sources.

.PARAMETER AllowStale
  With -NoBuild: pack them even when a source is newer. For a rehearsal, never for a release.

.PARAMETER OutDir
  Where the zip goes instead of build\release.
#>
[CmdletBinding()]
param([switch]$NoBuild, [switch]$AllowStale, [string]$OutDir)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
function Sha($path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLower() }

$asi = Join-Path $Root 'addon\build\Auteur.asi'
$cap = Join-Path $Root 'capture\build\auteur-capture.exe'
if (-not $NoBuild) {
    $env:AUTEUR_FULL = '1'  # a release is compiled whole, from nothing that was kept
    foreach ($bat in 'addon\build.bat', 'capture\build.bat') {
        $out = & cmd.exe /d /c "`"$(Join-Path $Root $bat)`" < NUL" 2>&1
        if ($LASTEXITCODE -ne 0) { throw "$bat failed:`n$($out | Select-Object -Last 15 | Out-String)" }
    }
}
foreach ($f in $asi, $cap) { if (-not (Test-Path -LiteralPath $f)) { throw "Not built: $f" } }
$stale = @()
if ($NoBuild) {
    foreach ($pair in @($asi, 'addon'), @($cap, 'capture')) {
        $made = (Get-Item -LiteralPath $pair[0]).LastWriteTimeUtc
        $stale += Get-ChildItem -LiteralPath (Join-Path $Root $pair[1]) -Recurse -File -Include *.cpp, *.h, *.def, *.bat |
            Where-Object { $_.FullName -notmatch '\\build(-[^\\]*)?\\' -and $_.Name -notlike 'testwin*' -and $_.LastWriteTimeUtc -gt $made } | ForEach-Object { $_.FullName.Substring($Root.Length + 1) }
    }
    if ($stale -and -not $AllowStale) { throw "The built programs are older than $($stale.Count) source(s): $($stale[0..4] -join ', '). Build again (without -NoBuild)." }
}
$need = & node (Join-Path $PSScriptRoot 'data\pe-imports.mjs') $asi $cap 2>&1
if ($LASTEXITCODE -ne 0) { throw "A program needs more than a clean Windows has:`n$($need | Out-String)" }

$version = (Select-String -LiteralPath (Join-Path $Root 'mcp\server.mjs') -Pattern "const VERSION = '([^']+)'").Matches[0].Groups[1].Value
$sdk = (& git -C (Join-Path $Root 'upstream\vicehook') describe --tags --always).Trim()
$name = "auteur-$version-win64"
$release = if ($OutDir) { New-Item -ItemType Directory -Force $OutDir | ForEach-Object FullName } else { Join-Path $Root 'build\release' }
$stage = Join-Path $release $name
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null

# What git tracks, or would: ignored files (local settings, notes, game data, pictures) never leave the machine.
$files = & git -C $Root -c core.quotepath=off ls-files -co --exclude-standard | Where-Object { $_ -notlike 'upstream/*' -and (Test-Path -LiteralPath (Join-Path $Root $_) -PathType Leaf) }
$vice = & git -C (Join-Path $Root 'upstream\vicehook') ls-files -- 'data/natives-*.json' 'data/native-names.json' data/LICENSE-nativedb LICENSE NOTICE.md | ForEach-Object { "upstream/vicehook/$_" }
if (-not $files -or -not $vice) { throw 'git listed no files. Is upstream\vicehook there (git submodule update --init)?' }
foreach ($f in @($files) + @($vice)) {
    $to = Join-Path $stage $f
    New-Item -ItemType Directory -Force (Split-Path -Parent $to) | Out-Null
    Copy-Item -LiteralPath (Join-Path $Root $f) -Destination $to
}
$pre = Join-Path $stage 'prebuilt'
New-Item -ItemType Directory -Force $pre | Out-Null
Copy-Item -LiteralPath $asi, $cap -Destination $pre
$manifest = [ordered]@{
    version = $version; vicehookSdk = $sdk; builtAt = (Get-Item -LiteralPath $asi).LastWriteTimeUtc.ToString('s') + 'Z'
    files = [ordered]@{ 'Auteur.asi' = (Sha (Join-Path $pre 'Auteur.asi')); 'auteur-capture.exe' = (Sha (Join-Path $pre 'auteur-capture.exe')) }
}
if ($stale) { $manifest.rehearsal = "older than $($stale.Count) source(s): do not publish" }
[IO.File]::WriteAllText((Join-Path $pre 'manifest.json'), ($manifest | ConvertTo-Json) + "`n")

# Nothing that says whose computer this is, in any file, the programs included. In text as it is and with doubled
# backslashes (JSON, C strings); in programs also as UTF-16.
$private = @(@($env:USERPROFILE, (& git -C $Root config user.email)) | Where-Object { $_ })
$marks = @($private; $private | ForEach-Object { $_.Replace('\', '\\') }; $private | ForEach-Object { $_.Replace('\', '/') }) | Select-Object -Unique
$found = foreach ($f in Get-ChildItem -LiteralPath $stage -Recurse -File) {
    $bytes = [IO.File]::ReadAllBytes($f.FullName)
    $texts = @([Text.Encoding]::UTF8.GetString($bytes)); if ($f.Extension -in '.asi', '.exe') { $texts += [Text.Encoding]::Unicode.GetString($bytes) }
    foreach ($m in $marks) { if ($texts | Where-Object { $_.IndexOf($m, [StringComparison]::OrdinalIgnoreCase) -ge 0 }) { $f.FullName.Substring($stage.Length + 1); break } }
}
if ($found) { throw "These files hold this computer's user folder or your email address: $($found -join ', '). Nothing was packed." }

$zip = "$stage.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, 'Optimal', $true)
"$(Sha $zip)  $name.zip" | Set-Content -LiteralPath "$zip.sha256" -Encoding ascii
Write-Host "$zip ($([math]::Round((Get-Item $zip).Length / 1MB, 1)) MB, $(@($files).Count + @($vice).Count + 3) files)"
if ($stale) { Write-Host "REHEARSAL ONLY: $($stale.Count) source(s) are newer than the programs in it, for example $($stale[0])." }
else { Write-Host "Now try it as a newcomer would: node tools\check\check-release.mjs `"$zip`" --vicehook <a ViceHook.dll>" }
