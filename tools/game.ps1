<#
.SYNOPSIS
  Starts, stops or reports the game under Vodka with a profile made for testing Auteur.

.DESCRIPTION
  The profile is separate from the player's: its own settings.ini and its own copy of the saves, in
  .local\test-profile (git ignores it). The game never writes to the player's saves or settings from here. The shader
  and streaming caches are shared with the launcher, because they are large and hold nothing personal.

  The game starts in the background: its window stays behind all others, it never takes the front, and nothing is typed or
  clicked through Windows. The press the title waits for comes from a controller that exists only inside the game process.
  Your keyboard and mouse do nothing in it. -Front starts it the ordinary way, to play or look yourself.

  What the profile is for: a picture good enough to judge a result by, frame times steady enough to measure with, and
  nothing on screen that is not the game. So: 2560x1440 from a 1707x960 render (DLSS quality), 60 fps, no
  generated frames, no motion blur, no HDR, no overlay.

.PARAMETER Action
  start | stop | status | reset. reset writes the profile's settings.ini again; with -Saves it also copies the player's
  saves again (the test saves are moved aside, not deleted).

.EXAMPLE
  pwsh tools\game.ps1 start -Wait
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)][ValidateSet('start', 'stop', 'status', 'reset')][string]$Action,
    [string]$Resolution = '2560x1440',
    [ValidateSet('series-x', 'series-s')][string]$Console = 'series-x',
    [int]$FrameRate = 60,
    [switch]$Saves,
    [switch]$Wait,
    [int]$WaitSeconds = 1200,   # a first start of a game or launcher version compiles shaders for many minutes
    [switch]$Front,             # start it like any program: in front, with the keyboard and mouse
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Profile_ = Join-Path $Root '.local\test-profile'
$Data = Join-Path $Profile_ 'data'
$TitleId = '7952987A'

function Read-Json($path) { if (Test-Path -LiteralPath $path) { Get-Content -Raw -LiteralPath $path | ConvertFrom-Json } else { $null } }
$local = Read-Json (Join-Path $Root 'auteur.local.json')
if (-not $local.gameDir) { throw 'auteur.local.json has no gameDir. Run tools\sync.ps1 once.' }
$Vodka = $local.gameDir
$Exe = Join-Path $Vodka 'vodka.exe'
if (-not (Test-Path -LiteralPath $Exe)) { throw "No vodka.exe in $Vodka. This script starts the game under Vodka only." }
# The launcher knows where the game's files, saves and caches are. Only read, never written.
$launcher = Read-Json (Join-Path $env:APPDATA 'app.skuza.vodka\launcher-config.json')
if (-not $launcher.paths.gameDir) { throw 'Vodka''s launcher has no game folder set. Start vodka-launcher.exe once and choose it.' }
$Paths = $launcher.paths

function Get-Game { Get-Process -Name 'vodka' -ErrorAction SilentlyContinue }
function Test-Pipe {
    $p = New-Object System.IO.Pipes.NamedPipeClientStream('.', 'auteur', [System.IO.Pipes.PipeDirection]::InOut)
    try { $p.Connect(200); $true } catch { $false } finally { $p.Dispose() }
}

$Settings = @"
[picture]
upscaler = dlss
upscaler_mode = quality
ray_reconstruction = on
frame_generation = off
frame_rate = $FrameRate
frame_pacing = on
frame_warp = off
reflex = on
hdr = off
neural_rendering = off
first_person = off
motion_blur = off
vignette = off
texture_detail = full
draw_scale = 80%
crowd_density = 75%
traffic_density = 75%
panel_key = off
"@

function Write-Settings {
    $dir = Join-Path $Data $TitleId
    New-Item -ItemType Directory -Force $dir | Out-Null
    Set-Content -LiteralPath (Join-Path $dir 'settings.ini') -Value $Settings -Encoding utf8
}
function Copy-Saves {
    $src = Join-Path $Paths.dataDir $TitleId
    $dst = Join-Path $Data $TitleId
    New-Item -ItemType Directory -Force $dst | Out-Null
    foreach ($n in 'saves', 'storage') {
        $from = Join-Path $src $n
        $to = Join-Path $dst $n
        if (-not (Test-Path -LiteralPath $from)) { continue }
        if (Test-Path -LiteralPath $to) { Move-Item -LiteralPath $to "$to-$(Get-Date -Format yyyyMMdd-HHmmss)" }
        Copy-Item -LiteralPath $from $to -Recurse
    }
}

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
# Is the player in the world? The addon answers earlier than that.
function Test-Playing {
    if (-not (Test-Pipe) -or -not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
    $out = & node (Join-Path $Root 'tools\gta-run.mjs') 'return (await me.exists()) && (await me.pos()).some(v => Math.abs(v) > 1)' 2>&1
    [bool]($out -match '=> true')
}
$PidFile = Join-Path $Profile_ 'game.pid'

switch ($Action) {
    'status' {
        $g = Get-Game
        if (-not $g) { 'not running'; break }
        "running: pid $($g.Id -join ','), pipe $(if (Test-Pipe) { 'answers' } else { 'not up yet' })"
        $log = Join-Path $Profile_ 'game.log.err'
        if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 400 | Select-String ' fps, ' | Select-Object -Last 1 | ForEach-Object { $_.Line -replace '^.*?(\d+\.\d fps, [^(]+).*$', '$1' } }
    }
    'stop' {
        $g = Get-Game
        if (-not $g) { 'not running'; break }
        # Only the game this script started: the owner may be playing their own.
        $mine = if (Test-Path -LiteralPath $PidFile) { [int](Get-Content -LiteralPath $PidFile -Raw) } else { 0 }
        if (-not $Force -and $g.Id -notcontains $mine) { throw "The running game (pid $($g.Id -join ',')) was not started by this script. -Force stops it anyway." }
        $g | ForEach-Object { $_.CloseMainWindow() | Out-Null }
        try { $g | Wait-Process -Timeout 15 -ErrorAction Stop } catch { Get-Game | Stop-Process -Force -ErrorAction SilentlyContinue }
        'stopped'
    }
    'reset' {
        if (Get-Game) { throw 'The game is running. Stop it first.' }
        Write-Settings
        if ($Saves) { Copy-Saves }
        "settings written$(if ($Saves) { ', saves copied' }) in $Data"
    }
    'start' {
        $running = Get-Game
        if ($running -and -not $Wait) { 'already running'; break }
        if ($running) {
            # Already up: wait for it.
            $mine = if (Test-Path -LiteralPath $PidFile) { [int](Get-Content -LiteralPath $PidFile -Raw) } else { 0 }
            $p = $running | Where-Object Id -EQ $mine | Select-Object -First 1
            if (-not $p) { throw "The running game (pid $($running.Id -join ',')) was not started by this script." }
        } else {
            if (-not (Test-Path -LiteralPath (Join-Path $Data "$TitleId\saves"))) { Copy-Saves }
            Write-Settings
            $envs = @{
                LARP_GAME_DIR = $Paths.gameDir; LARP_DATA_DIR = $Data; LARP_CACHE_DIR = $Paths.cacheDir
                LARP_DLSS_PATH = Join-Path $Vodka 'dlss'; LARP_STREAMLINE_DIR = Join-Path $Vodka 'streamline'
                LARP_FSR_PATH = Join-Path $Vodka 'fsr'; LARP_MNK_BINDINGS = $Paths.bindings
                LARP_RESOLUTION = $Resolution; LARP_RT = 'hardware'; LARP_ASYNC_COMPUTE = '1'
                LARP_SUBRENDER_WORKERS = '8'; LARP_RAIN_FIX = '1'; LARP_PERF_OVERLAY = '0'; LARP_VSYNC = '0'
            }
            foreach ($k in $envs.Keys) { [Environment]::SetEnvironmentVariable($k, $envs[$k], 'Process') }
            $log = Join-Path $Profile_ 'game.log'
            if (-not $Front) {
                $keys = Join-Path $Profile_ 'title-press.txt'
                [IO.File]::WriteAllText($keys, ((1..16 | ForEach-Object { 10 + 15 * $_ } | ForEach-Object { "${_}s press A 200" }) -join "`n") + "`n")
                [Environment]::SetEnvironmentVariable('LARP_INPUT_SCRIPT', $keys, 'Process')
                [Environment]::SetEnvironmentVariable('LARP_MNK', '0', 'Process')
                [Environment]::SetEnvironmentVariable('LARP_DISPLAY_MODE', 'windowed', 'Process')
                [void][AuteurBg]::Back(0)
            }
            # Its output goes to files of its own: a game that held this script's output open would keep "game.ps1 start | ..." waiting.
            $p = Get-Process -Id ([AuteurBg]::Start($Exe, "run `"$(Join-Path $Paths.gameDir 'game_scarlett_master.exe')`" --execute --console $Console", $Vodka, $log))
            Set-Content -LiteralPath $PidFile -Value $p.Id
            "started pid $($p.Id)"
        }
        if ($Wait) {
            $until = (Get-Date).AddSeconds($WaitSeconds)
            $began = Get-Date
            while ((Get-Date) -lt $until) {
                if ($p.HasExited) { throw "The game ended with code $($p.ExitCode). See $log.err" }
                if (Test-Playing) { "in the world after $([int]((Get-Date) - $began).TotalSeconds) s"; return }
                # Every 100 ms: a window that comes up in front goes back before anybody has typed into it.
                for ($i = 0; $i -lt 10; $i++) { if (-not $Front) { [void][AuteurBg]::Back($p.Id) }; Start-Sleep -Milliseconds 100 }
            }
            throw "The player was not in the world after $WaitSeconds s (pipe $(if (Test-Pipe) { 'answers' } else { 'never came up' })). See $log.err"
        }
    }
}
