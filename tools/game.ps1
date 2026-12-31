<#
.SYNOPSIS
  Starts, stops or reports games under Tequila's native engine that are not the user's: Auteur's own, and test games. Each has a
  profile and a lane of its own.

.DESCRIPTION
  A lane is one game: its own settings, saves, mods folder, caches, log and pipe, in .local\lanes\<n> (git ignores it).
  Several lanes can run at once. Tequila's launcher, its settings and its saves are only read, never written, and a lane
  never touches a game this script did not start.

  Lane "own" is Auteur's own game, the one agents film in. It answers on the pipe auteur-own, so it can run beside the user's.
  Lanes 1 to 9 are test games.

  Three profiles:
    film   (lane own) the user's graphics settings, read from the launcher, without what spoils a recording: no generated
           frames, HDR, motion blur, vignette, ray reconstruction or overlay. 2560x1440, at most 60 fps, full draw distance.
    look   a picture good enough to judge by: 2560x1440 from 1707x960 (DLSS quality), ray tracing, Series X
           textures, 40 fps. No ray reconstruction in any: with it a new color takes seconds to show.
    state  for checks that read the game and take no picture: 1280x720 from 640x360, Series S memory,
           shorter draw distance, thinner crowds, 30 fps (the game's own rate). Its pictures are coarse: do not judge by them.

  An agent's session finds lane own and lane 1 by itself. For a tool in a terminal, and for lane 2 and up, set AUTEUR_PIPE first;
  start says how. Runs in Windows PowerShell 5.1 too, which every Windows has.
  The game starts in the background: its window stays behind all others and nothing is typed or clicked through Windows.
  Tequila itself presses A on the title until the world is there, and then stops. -Front starts it the ordinary way.

.PARAMETER Set
  Graphics settings for this start only, by the names of the launcher's settings.ini: -Set "draw_scale=80%;frame_rate=30".

.PARAMETER Action
  start | stop | status | prepare | reload | reset. prepare makes a lane ready without starting it. stop without -Lane stops every lane. reload puts the addon that was built last into a
  running lane. reset takes fresh test saves for a lane and drops its caches; the old saves are moved aside.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File tools\game.ps1 start -Lane own -Wait
  pwsh tools\game.ps1 start -Wait
  pwsh tools\game.ps1 start -Lane 2 -Profile state -Wait
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)][ValidateSet('start', 'stop', 'status', 'prepare', 'reload', 'reset')][string]$Action,
    [ValidateSet('', 'film', 'look', 'state')][string]$Profile = '',   # empty: film for lane own, look for the others
    [ValidatePattern('^$|^own$|^[1-9]$')][string]$Lane = '',      # empty: lane 1, or every lane for stop and status
    [ValidatePattern('^$|^\d+x\d+$')][string]$Resolution = '',
    [ValidateRange(0, 240)][int]$FrameRate = 0,
    [ValidateSet('', 'on', 'off')][string]$RayTracing = '',   # for one start; empty: what the profile says
    [ValidatePattern('^$|^\s*\w+\s*=[^;=]+(;\s*\w+\s*=[^;=]+)*;?\s*$')][string]$Set = '',
    [ValidateSet('', 'windowed', 'borderless')][string]$Window = '',      # with -Front; empty: the launcher's usual
    [switch]$Wait,
    [int]$WaitSeconds = 600,
    [int]$NeedCommitGB = 20,     # a native game takes 18.5 GB (look) or 14.8 GB (state), of it 9 to 11 GB in memory
    [int]$NeedRamGB = 13,
    [switch]$Sound,              # let it be heard: a lane plays silence, and recordings have its sound all the same
    [switch]$Front,              # start it like any program: in front, with the keyboard and mouse
    [switch]$Force               # start although a game of somebody else runs
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
# A second checkout can use lanes that are prepared already (3.4 GB each) in place of its own.
$Lanes = if ($env:AUTEUR_LANES) { $env:AUTEUR_LANES } else { Join-Path $Root '.local\lanes' }
$TitleId = '7952987A'
# A test asks through whoever starts the game for it, so its settings come in the environment.
if (-not $Set -and $env:AUTEUR_PICTURE) { $Set = $env:AUTEUR_PICTURE }
if (-not $Profile) { $Profile = if ($Lane -eq 'own') { 'film' } else { 'look' } }
# No ray reconstruction: it carries the light of earlier frames along, and a new colour on a thing that stands still shows for
# more than three seconds as a mix with the old one. Without it the first picture is right.
# Ray tracing stays on in both. Since Tequila 0.7.2 the native engine starts without it too (-RayTracing off), but at 30 fps that
# saves nothing that counts, and at night the shadows of lamps are gone.
# film names no console, card budget or workers: the launcher's own choice fits a computer nobody here has seen.
$Presets = @{
    film  = @{ resolution = '2560x1440'; fps = 60 }
    look  = @{ console = 'series-x'; resolution = '2560x1440'; fps = 40; mode = 'quality';     rr = 'off'; rays = 'hardware'; draw = '80%'; people = '65%'; workers = 8; card = 12288 }
    state = @{ console = 'series-s'; resolution = '1280x720';  fps = 30; mode = 'performance'; rr = 'off'; rays = 'hardware'; draw = '60%'; people = '40%'; workers = 5; card = 6144 }
}

function Read-Json($path) { if (Test-Path -LiteralPath $path) { Get-Content -Raw -Encoding UTF8 -LiteralPath $path | ConvertFrom-Json } else { $null } }
function Get-Memory { $o = Get-CimInstance Win32_OperatingSystem; [pscustomobject]@{ Ram = $o.FreePhysicalMemory / 1MB; Commit = $o.FreeVirtualMemory / 1MB } }
# UTF-8 without a mark at the start, which Windows PowerShell would write and the game would read as part of the first line.
function Write-Text($path, $text) { [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false)) }
function Get-LaneDir([string]$n) { Join-Path $Lanes "$n" }
function Get-PipeName([string]$n) { if ($n -eq '1') { 'auteur' } else { "auteur-$n" } }
# The process a lane started, and the native game that one starts. A process number is given out again, so its start time counts too.
function Get-Lane([string]$n) {
    $note = Read-Json (Join-Path (Get-LaneDir $n) 'game.json')
    if (-not $note) { return }
    $starter = Get-Process -Id $note.pid -ErrorAction SilentlyContinue
    if (-not $starter -or $starter.StartTime.Ticks -ne $note.started) { return }
    $child = Get-CimInstance Win32_Process -Filter "ParentProcessId=$($note.pid) AND Name='tequila.exe'" |
        Where-Object { $_.ExecutablePath -like '*\native\tequila.exe' -and $_.CommandLine -notmatch 'prepare|pc-program' } | Select-Object -First 1
    [pscustomobject]@{ Lane = $n; Starter = $starter; Game = if ($child) { Get-Process -Id $child.ProcessId -ErrorAction SilentlyContinue }; Profile = $note.profile }
}
function Get-AllLanes { if (Test-Path -LiteralPath $Lanes) { Get-ChildItem -LiteralPath $Lanes -Directory | Where-Object Name -Match '^(\d|own)$' | ForEach-Object { Get-Lane $_.Name } } }
function Test-Pipe([string]$n) { @(Get-ChildItem '\\.\pipe\' -ErrorAction SilentlyContinue | ForEach-Object FullName) -contains "\\.\pipe\$(Get-PipeName $n)" }
function Use-Pipe([string]$n) { $env:AUTEUR_PIPE = "\\.\pipe\$(Get-PipeName $n)" }

$local = Read-Json (Join-Path $Root 'auteur.local.json')
if (-not $local.gameDir) { throw 'auteur.local.json has no gameDir. Run tools\sync.ps1 -GameDir <the folder with tequila.exe> once.' }
$Tequila = $local.gameDir
$Exe = Join-Path $Tequila 'tequila.exe'
if (-not (Test-Path -LiteralPath $Exe)) { throw "No tequila.exe in $Tequila. This script starts the game under Tequila only." }
# The launcher knows where the game's files, saves and caches are. Only read, never written.
$launcher = Read-Json (Join-Path $env:APPDATA 'app.tequila.launcher\launcher-config.json')
if (-not $launcher.paths.gameDir) { throw 'Tequila''s launcher has no game folder set. Start tequila-launcher.exe once and choose it.' }
$Paths = $launcher.paths

Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
// Everything here leaves the user's window, keyboard and mouse alone: the game starts without being activated, its window
// goes behind all others, and if it takes the front by itself the window that had it gets it back.
public static class AuteurBg {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct SI { public int cb; public string r, desk, title; public int x,y,w,h,cx,cy,fill,flags; public short show, r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] public struct PI { public IntPtr p, t; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] public struct SA { public int n; public IntPtr d; public bool inherit; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr a, IntPtr b, bool inh, uint flags, IntPtr env, string dir, ref SI si, out PI pi);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFileW(string f, uint acc, uint share, ref SA sa, uint disp, uint fl, IntPtr t);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int n);
  [DllImport("kernel32.dll")] static extern bool SetHandleInformation(IntPtr h, uint mask, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  delegate bool E(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr l);
  public static int Start(string exe, string args, string dir, string log) {
    // The game must not hold this script's own output open, or whoever reads it waits until the game ends.
    foreach (int n in new int[] { -10, -11, -12 }) SetHandleInformation(GetStdHandle(n), 1, 0);
    SA sa = new SA(); sa.n = Marshal.SizeOf(typeof(SA)); sa.inherit = true;
    IntPtr o = CreateFileW(log, 0x40000000, 3, ref sa, 2, 0x80, IntPtr.Zero), e = CreateFileW(log + ".err", 0x40000000, 3, ref sa, 2, 0x80, IntPtr.Zero);
    SI si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); si.flags = 0x101; si.show = 4 /* SW_SHOWNOACTIVATE */; si.o = o; si.e = e;
    PI pi; bool ok = CreateProcessW(exe, new StringBuilder("\"" + exe + "\" " + args), IntPtr.Zero, IntPtr.Zero, true, 0x08000000 /* no console */, IntPtr.Zero, dir, ref si, out pi);
    int err = Marshal.GetLastWin32Error(); CloseHandle(o); CloseHandle(e); if (!ok) throw new Exception("CreateProcess: " + err); CloseHandle(pi.p); CloseHandle(pi.t); return pi.pid;
  }
  static IntPtr last = IntPtr.Zero;
  // Sends the game's windows to the back; true when the game had taken the front and it was given back.
  public static bool Back(int pid) {
    EnumWindows((h, l) => { uint q; GetWindowThreadProcessId(h, out q); if (q == pid && IsWindowVisible(h)) SetWindowPos(h, (IntPtr)1, 0, 0, 0, 0, 0x4013); return true; }, IntPtr.Zero);
    IntPtr f = GetForegroundWindow(); uint fp; GetWindowThreadProcessId(f, out fp);
    if (fp == pid) { if (last != IntPtr.Zero) SetForegroundWindow(last); return true; }
    if (f != IntPtr.Zero) last = f; return false;
  }
}
"@

# Every process a lane ever had, by number and start time. A game that is still closing, or that outlived its starter, is the lane's and not the player's.
function Get-SeenFile([string]$n) { Join-Path (Get-LaneDir $n) 'processes.txt' }
function Add-Seen([string]$n, $processes) {
    $file = Get-SeenFile $n; $have = @(Get-Content -LiteralPath $file -ErrorAction SilentlyContinue)
    $new = @($processes | Where-Object { $_ } | ForEach-Object { try { $began = "$($_.StartTime.Ticks)"; if ($began) { "$($_.Id) $began" } } catch { } } | Where-Object { $have -notcontains $_ })
    if ($new) { Set-Content -LiteralPath $file -Encoding ascii -Value @(@($have) + $new | Select-Object -Last 40) }
}
# With -Closing also those that have ended and still give their memory back: Windows lists them for up to a minute, and some no longer tell when they began.
function Get-Seen([string]$n, [switch]$Closing) {
    $lines = @(Get-Content -LiteralPath (Get-SeenFile $n) -ErrorAction SilentlyContinue)
    if (-not $lines) { return }
    # Out of the whole list: PowerShell 7 does not find one that is closing by its number.
    $listed = @{}; foreach ($p in @(Get-Process -ErrorAction SilentlyContinue)) { $listed["$($p.Id)"] = $p }
    foreach ($line in $lines) {
        $id, $ticks = $line -split ' '
        $p = $listed[$id]
        if (-not $p) { continue }
        # PowerShell gives nothing, and no error, for a start time it may not read.
        $began = try { "$($p.StartTime.Ticks)" } catch { '' }
        if (-not $began) { if ($Closing) { $p } } elseif ($began -eq $ticks -and ($Closing -or -not $p.HasExited)) { $p }
    }
}

function Stop-Lane([string]$n) {
    $l = Get-Lane $n
    if ($l) { Add-Seen $n @($l.Game, $l.Starter) }
    $all = @(Get-Seen $n)
    if ($all) {
        $all | ForEach-Object { try { [void]$_.CloseMainWindow() } catch { } }
        try { $all | Wait-Process -Timeout 12 -ErrorAction Stop } catch {
            $all | Where-Object { -not $_.HasExited } | Stop-Process -Force -ErrorAction SilentlyContinue
            $all | Wait-Process -Timeout 20 -ErrorAction SilentlyContinue
        }
    }
    Remove-Item -LiteralPath (Join-Path (Get-LaneDir $n) 'game.json') -Force -ErrorAction SilentlyContinue
    if ($all) { "lane ${n}: stopped" } else { "lane ${n}: not running" }
}

function Copy-Mods([string]$n) {
    $from = Join-Path $Tequila 'mods'; $to = Join-Path (Get-LaneDir $n) 'mods'
    New-Item -ItemType Directory -Force $to | Out-Null
    # A running game holds ViceHook.dll: it is copied only when it is another one.
    $hook = Join-Path $from 'ViceHook.dll'; $mine = Join-Path $to 'ViceHook.dll'
    if (-not (Test-Path -LiteralPath $mine) -or (Get-FileHash -LiteralPath $mine).Hash -ne (Get-FileHash -LiteralPath $hook).Hash) { Copy-Item -LiteralPath $hook $mine -Force }
    # The newest build of this checkout, or the one a release brought; without either, what is installed.
    $asi = @((Join-Path $Root 'addon\build\Auteur.asi'), (Join-Path $Root 'prebuilt\Auteur.asi'), (Join-Path $from 'Auteur.asi')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $asi -or -not (Test-Path -LiteralPath $hook)) { throw "ViceHook or Auteur is not installed in $from. node tools\check-install.mjs says what is missing." }
    Copy-Item -LiteralPath $asi (Join-Path $to 'Auteur.asi') -Force
    # What the game was seen to end in is worth knowing in a new lane; a lane that has its own list keeps it.
    $refused = Join-Path $from 'Auteur.refused'
    if ((Test-Path -LiteralPath $refused) -and -not (Test-Path -LiteralPath (Join-Path $to 'Auteur.refused'))) { Copy-Item -LiteralPath $refused $to }
    Set-Content -LiteralPath (Join-Path $to 'ViceHook.ini') -Encoding ascii -Value "[pipe]`non = 1`nname = ViceHook-$n"
    $to
}

function Copy-Saves([string]$n) {
    $src = Join-Path $Root ".local\test-profile\data\$TitleId"      # the test saves there have been since December 22
    if ($n -eq 'own' -or -not (Test-Path -LiteralPath (Join-Path $src 'saves'))) { $src = Join-Path $Paths.dataDir $TitleId }
    $dst = Join-Path (Get-LaneDir $n) "data\$TitleId"
    New-Item -ItemType Directory -Force $dst | Out-Null
    foreach ($x in 'saves', 'storage') {
        $a = Join-Path $src $x; $b = Join-Path $dst $x
        if (-not (Test-Path -LiteralPath $a)) { continue }
        if (Test-Path -LiteralPath $b) { Move-Item -LiteralPath $b "$b-$(Get-Date -Format yyyyMMdd-HHmmss)" }
        Copy-Item -LiteralPath $a $b -Recurse
    }
}

# Compiled pipelines are one file that the game adds to, so lanes cannot share it with each other or with the player. A copy of
# the player's saves a lane from compiling 114,000 of them.
function Copy-Cache([string]$n) {
    $cache = Join-Path (Get-LaneDir $n) 'cache'
    $to = Join-Path $cache 'pipelines\pc'
    New-Item -ItemType Directory -Force (Join-Path $cache 'dstorage') | Out-Null
    if (Test-Path -LiteralPath (Join-Path $to 'pipelines.bin')) { return $cache }
    $from = Join-Path $Paths.cacheDir 'pipelines\pc'
    if (-not (Test-Path -LiteralPath (Join-Path $from 'pipelines.bin'))) { throw "Tequila has no compiled pipelines in $from yet. Start the native version once from its launcher." }
    if (Get-Foreign) { throw 'A new lane copies the compiled pipelines, and the game that runs now may be writing them. Close it first (only this once: the copy is kept).' }
    $part = "$to.part"
    if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Recurse -Force }
    New-Item -ItemType Directory -Force (Split-Path -Parent $to) | Out-Null
    Copy-Item -LiteralPath $from $part -Recurse
    if (Test-Path -LiteralPath $to) { Remove-Item -LiteralPath $to -Recurse -Force }
    Move-Item -LiteralPath $part $to
    $cache
}

# The text of a settings.ini with these values ("a=1;b=2") in place of its own: where the name stands already, else in [picture].
function Set-Ini([string]$text, [string]$values) {
    $lines = [Collections.Generic.List[string]]@($text -split "\r?\n")
    foreach ($pair in $values -split ';' | Where-Object { $_.Trim() }) {
        $name, $value = $pair -split '=', 2 | ForEach-Object { $_.Trim() }
        $at = $lines.FindIndex([Predicate[string]] { param($l) $l -match "^\s*$name\s*=" })
        if ($at -ge 0) { $lines[$at] = "$name = $value"; continue }
        $head = $lines.FindIndex([Predicate[string]] { param($l) $l -match '^\s*\[picture\]' })
        if ($head -lt 0) { $lines.Insert(0, '[picture]'); $head = 0 }
        $lines.Insert($head + 1, "$name = $value")
    }
    $lines -join "`n"
}

function Write-Settings([string]$n, $p) {
    $dir = Join-Path (Get-LaneDir $n) "data\$TitleId"
    New-Item -ItemType Directory -Force $dir | Out-Null
    $file = Join-Path $dir 'settings.ini'
    if ($Profile -eq 'film') {
        # What the user set stays: they know what their card can do. Only what spoils a recording is changed.
        $theirs = Join-Path $Paths.dataDir "$TitleId\settings.ini"
        $text = if (Test-Path -LiteralPath $theirs) { Get-Content -Raw -Encoding UTF8 -LiteralPath $theirs } else { "[picture]`n" }
        $text = Set-Ini $text "ray_reconstruction=off;beer_rr=off;frame_generation=off;frame_warp=off;frame_rate=$($p.fps);reflex=off;hdr=off;neural_rendering=off;first_person=off;motion_blur=off;vignette=off;draw_scale=100%;perf_alerts=off"
        Write-Text $file (Set-Ini $text $Set)
        return
    }
    Write-Text $file (Set-Ini @"
[picture]
upscaler = dlss
upscaler_mode = $($p.mode)
ray_reconstruction = $($p.rr)
beer_rr = off
frame_generation = off
frame_warp = off
frame_rate = $($p.fps)
reflex = off
hdr = off
neural_rendering = off
first_person = off
motion_blur = off
vignette = off
texture_detail = full
draw_scale = $($p.draw)
crowd_density = $($p.people)
traffic_density = $($p.people)
perf_alerts = off
"@ $Set)
}

# Whose games run that no lane started? The player's, most likely.
function Get-Foreign {
    $mine = @(Get-AllLanes | ForEach-Object { $_.Starter.Id; if ($_.Game) { $_.Game.Id } })
    if (Test-Path -LiteralPath $Lanes) { $mine += @(Get-ChildItem -LiteralPath $Lanes -Directory | Where-Object Name -Match '^(\d|own)$' | ForEach-Object { Get-Seen $_.Name -Closing } | ForEach-Object Id) }
    # A lane's program starts others for a moment (it prepares, it compiles). They are the lane's too.
    $all = @(Get-CimInstance Win32_Process -Filter "Name='tequila.exe' OR Name='vodka.exe'")
    $ours = @($all | Where-Object { $mine -contains $_.ProcessId -or $mine -contains $_.ParentProcessId } | ForEach-Object ProcessId)
    Get-Process -Name 'tequila', 'vodka' -ErrorAction SilentlyContinue | Where-Object { $mine -notcontains $_.Id -and $ours -notcontains $_.Id }
}

# Does this lane's own game answer, through the addon from this lane's folder, with the player in the world?
function Test-Playing([string]$n) {
    if (-not (Test-Pipe $n)) { return $false }
    $out = & node (Join-Path $Root 'tools\lib\lane-ready.mjs') (Join-Path (Get-LaneDir $n) 'mods') $(if (-not $Sound) { '--silent' }) 2>&1
    if ($LASTEXITCODE -eq 4) { [void](Stop-Lane $n); throw "lane ${n} was stopped: $out" }
    if ($LASTEXITCODE -eq 3) { throw "lane ${n}: $out" }
    $LASTEXITCODE -eq 0
}

# Everything a lane needs before its game starts. Returns what the start has to know.
function Initialize-Lane([string]$n) {
    $p = $Presets[$Profile].Clone()
    if ($Profile -eq 'film') { $p.console = $launcher.launch.console; $p.rays = $launcher.launch.rt }
    if ($Resolution) { $p.resolution = $Resolution }
    if ($FrameRate) { $p.fps = $FrameRate }
    if ($env:AUTEUR_RESOLUTION) { $p.resolution = $env:AUTEUR_RESOLUTION }      # the shape of the window, for the same checks
    if ($RayTracing) { $p.rays = if ($RayTracing -eq 'on') { 'hardware' } else { 'off' } }
    New-Item -ItemType Directory -Force (Get-LaneDir $n) | Out-Null
    $p.cache = Copy-Cache $n
    if (-not (Test-Path -LiteralPath (Join-Path (Get-LaneDir $n) "data\$TitleId\saves"))) { Copy-Saves $n }
    Write-Settings $n $p
    $p.mods = Copy-Mods $n
    # The user's keys, for who plays in this game. The launcher writes to this file, so it is a copy.
    $keys = @($Paths.bindings, (Join-Path $Tequila 'native\bindings.ini')) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
    if ($keys) { Copy-Item -LiteralPath $keys (Join-Path (Get-LaneDir $n) 'bindings.ini') -Force }
    $p
}

switch ($Action) {
    'prepare' {
        if (-not $Lane) { $Lane = '1' }
        if (Get-Lane $Lane) { throw "Lane $Lane runs already." }
        [void](Initialize-Lane $Lane)
        "lane ${Lane}: ready for $Profile"
    }
    'status' {
        $m = Get-Memory
        "free: $([math]::Round($m.Ram, 1)) GB of memory, $([math]::Round($m.Commit, 1)) GB of commit"
        $running = @(Get-AllLanes | Where-Object { -not $Lane -or $_.Lane -eq $Lane })
        if (-not $running) { 'no lane runs' }
        foreach ($l in $running) {
            $g = if ($l.Game) { $l.Game } else { $l.Starter }
            "lane $($l.Lane): $($l.Profile), $(if ($l.Game) { 'native' } else { 'no native game yet' }), pid $($g.Id), $([math]::Round($g.WorkingSet64 / 1GB, 1)) GB in memory, $([math]::Round($g.PrivateMemorySize64 / 1GB, 1)) GB private, pipe $(if (Test-Pipe $l.Lane) { 'is there' } else { 'not up yet' })"
            Get-ChildItem -LiteralPath (Get-LaneDir $l.Lane) -Filter '*.log*' | Sort-Object LastWriteTime -Descending | ForEach-Object {
                Get-Content -LiteralPath $_.FullName -Tail 400 | Select-String 'render::frames: [\d.]+ fps' | Select-Object -Last 1 } | Select-Object -First 1 |
                ForEach-Object { '  ' + ($_.Line -replace '^.*render::frames: ', '') }
        }
        $other = @(Get-Foreign); if ($other) { "not started here: pid $($other.Id -join ', ')" }
    }
    'stop' { if ($Lane) { Stop-Lane $Lane } else { $l = @(Get-AllLanes); if ($l) { $l | ForEach-Object { Stop-Lane $_.Lane } } else { 'no lane runs' } } }
    'reload' {
        if (-not $Lane) { $Lane = '1' }
        if (-not (Get-Lane $Lane)) { throw "Lane $Lane does not run." }
        $mods = Copy-Mods $Lane; Use-Pipe $Lane
        & node (Join-Path $Root 'tools\reload.mjs') $mods
        if ($LASTEXITCODE) { throw "Lane $Lane did not take the new addon." }
    }
    'reset' {
        if (-not $Lane) { $Lane = '1' }
        if (Get-Lane $Lane) { throw "Lane $Lane runs. Stop it first." }
        $cache = Join-Path (Get-LaneDir $Lane) 'cache'
        if (Test-Path -LiteralPath $cache) { Remove-Item -LiteralPath $cache -Recurse -Force }
        Copy-Saves $Lane
        "lane ${Lane}: fresh saves; its caches are made again at the next start"
    }
    'start' {
        if (-not $Lane) { $Lane = '1' }
        $dir = Get-LaneDir $Lane
        if (Get-Lane $Lane) { throw "Lane $Lane runs already." }
        $other = @(Get-Foreign)
        if ($other -and -not $Force) { throw "A game runs that no lane started (pid $($other.Id -join ', ')). It may be the user's: ask them. Either they close it, or -Force starts this one beside it." }
        if (Test-Pipe $Lane) { throw "Something answers on lane $Lane's pipe already." }
        $m = Get-Memory
        if ($m.Commit -lt $NeedCommitGB -or $m.Ram -lt $NeedRamGB) { throw "NOT STARTED: $([math]::Round($m.Ram, 1)) GB of memory and $([math]::Round($m.Commit, 1)) GB of commit are free; $NeedRamGB and $NeedCommitGB are needed." }
        $p = Initialize-Lane $Lane

        # Nothing that is set in this shell for a game of the player's may reach a lane.
        Get-ChildItem Env: | Where-Object Name -Match '^(LARP|TEQUILA)_' | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process') }
        $envs = @{
            LARP_ENGINE = 'native'; LARP_GAME_DIR = $Paths.gameDir; LARP_DATA_DIR = Join-Path $dir 'data'; LARP_CACHE_DIR = $p.cache
            LARP_MODS_DIR = $p.mods; LARP_LOG_FILE = Join-Path $dir 'tequila.log'
            LARP_DLSS_PATH = Join-Path $Tequila 'dlss'; LARP_STREAMLINE_DIR = Join-Path $Tequila 'streamline'
            LARP_RESOLUTION = $p.resolution; LARP_ASYNC_COMPUTE = '1'
            # The launcher keeps the keys and pictures of every game in its own folder unless it is told another.
            LARP_MNK_BINDINGS = Join-Path $dir 'bindings.ini'; LARP_SCREENSHOT_DIR = Join-Path $dir 'screenshots'
            LARP_VSYNC = '0'; LARP_PERF_OVERLAY = '0'; LARP_HIDE_PIPELINE_BANNER = '1'
            LARP_SKIP_INTRO = 'all'; LARP_SKIP_START = '1'
            LARP_DSTORAGE_CACHE_GB = '6'; LARP_INFLATE_CACHE_MB = '128'     # the engine's own: 256 GB on disk, 768 MB in memory
            LARP_KEEP_AWAKE = '0'; LARP_CARD_AWAKE = '0'                    # the screen may sleep; no thread that only keeps the card busy
            LARP_DS_HAPTICS = '0'; LARP_DS_TRIGGERS = '0'; LARP_DS_SPEAKER = '0'   # the player's controller stays still
            AUTEUR_PIPE = "\\.\pipe\$(Get-PipeName $Lane)"
        }
        if ($p.rays) { $envs.LARP_RAY_TRACING = $p.rays; $envs.LARP_RT = $p.rays }
        if ($p.workers) { $envs.LARP_SUBRENDER_WORKERS = "$($p.workers)" }
        if (-not $Sound) { $envs.AUTEUR_SILENT = 'on' }
        if (-not $Front) { $envs.LARP_MNK = '0'; $envs.LARP_DISPLAY_MODE = 'windowed'; [void][AuteurBg]::Back(0) }
        elseif ($Window) { $envs.LARP_DISPLAY_MODE = $Window }
        # LARP_... in -Set is a switch of the launcher's own, not a picture setting.
        foreach ($m in [regex]::Matches($Set, '(LARP_\w+)\s*=\s*([^;]+)')) { $envs[$m.Groups[1].Value] = $m.Groups[2].Value.Trim() }
        foreach ($k in $envs.Keys) { [Environment]::SetEnvironmentVariable($k, $envs[$k], 'Process') }
        $began = Get-Date
        $gameArgs = "run `"$(Join-Path $Paths.gameDir 'game_scarlett_master.exe')`" --execute"
        if ($p.console) { $gameArgs += " --console $($p.console)" }
        if ($p.card) { $gameArgs += " --card-budget $($p.card)" }
        $s = Get-Process -Id ([AuteurBg]::Start($Exe, $gameArgs, $Tequila, (Join-Path $dir 'game.log')))
        @{ pid = $s.Id; started = $s.StartTime.Ticks; profile = $Profile } | ConvertTo-Json | ForEach-Object { Write-Text (Join-Path $dir 'game.json') $_ }
        Add-Seen $Lane $s
        "lane ${Lane}: $Profile, pid $($s.Id)"
        if ($Lane -eq 'own') { "This is Auteur's own game. An agent's session finds it by itself; in a terminal: `$env:AUTEUR_PIPE = '$($envs.AUTEUR_PIPE)'" }
        elseif ($Lane -ne '1') { "for its tools: `$env:AUTEUR_PIPE = '$($envs.AUTEUR_PIPE)'; `$env:AUTEUR_DATA = '$(Join-Path $dir 'auteur-data')'" }
        if (-not $Wait) { break }
        $next = Get-Date
        while (((Get-Date) - $began).TotalSeconds -lt $WaitSeconds) {
            if ($s.HasExited) { throw "The game ended with code $($s.ExitCode). See $dir\game.log" }
            $l = Get-Lane $Lane
            if ($l.Game) { Add-Seen $Lane $l.Game }
            $m = Get-Memory
            # The native game ended while it started: Tequila goes on with the classic engine, which is another test.
            $died = Select-String -LiteralPath (Join-Path $dir 'game.log') -Pattern '^native .*the game ended while starting' -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($died) { [void](Stop-Lane $Lane); throw "Lane ${Lane}: the native game ended while it started. See $dir\tequila-native.log and data\$TitleId\crashes.log" }
            if ($m.Commit -lt 4 -or $m.Ram -lt 2.5) { [void](Stop-Lane $Lane); throw "STOPPED: memory ran low while lane $Lane loaded." }
            if ((Get-Date) -ge $next) {
                if (Test-Playing $Lane) {
                    # Tequila falls back to the classic engine by itself: that would be another test than the one asked for.
                    if (-not $l.Game) { [void](Stop-Lane $Lane); throw "Lane $Lane came up in the classic engine. $dir\game.log says why." }
                    "lane ${Lane}: in the world after $([int]((Get-Date) - $began).TotalSeconds) s"; return
                }
                $next = (Get-Date).AddSeconds(2)
            }
            # Every 100 ms: a window that comes up in front goes back before anybody has typed into it.
            for ($i = 0; $i -lt 10; $i++) {
                if (-not $Front) { foreach ($q in @($l.Starter, $l.Game)) { if ($q) { [void][AuteurBg]::Back($q.Id) } } }
                Start-Sleep -Milliseconds 100
            }
        }
        throw "Lane $Lane was not in the world after $WaitSeconds s (pipe $(if (Test-Pipe $Lane) { 'is there' } else { 'never came up' })). It still runs. See $dir\game.log"
    }
}
