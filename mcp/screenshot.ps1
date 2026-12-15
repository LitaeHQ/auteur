# Auteur MCP - a picture of the game's window, as a JPEG no wider than -MaxWidth.
# PrintWindow (with PW_RENDERFULLCONTENT) reads the window from the compositor, so it works while another window covers
# the game; when that gives a blank picture, the screen is copied where the window is (it must be in view then).
param([Parameter(Mandatory = $true)][int]$ProcessId, [Parameter(Mandatory = $true)][string]$Out, [int]$MaxWidth = 1280)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class KsWin {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    public delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr mon, int type, out uint x, out uint y);

    // The game's own window: the biggest visible one of the process that isn't a layered overlay (ViceHook's).
    public static IntPtr Find(uint pid) {
        IntPtr best = IntPtr.Zero; long bestArea = 0;
        EnumWindows(delegate(IntPtr h, IntPtr l) {
            uint p; GetWindowThreadProcessId(h, out p);
            if (p != pid || !IsWindowVisible(h)) return true;
            if ((GetWindowLong(h, -20) & 0x00080000) != 0) return true;  // WS_EX_LAYERED
            RECT r; GetClientRect(h, out r);
            long area = (long)(r.R - r.L) * (r.B - r.T);
            if (area > bestArea) { bestArea = area; best = h; }
            return true;
        }, IntPtr.Zero);
        return best;
    }
}
"@
[void][KsWin]::SetProcessDPIAware()
$hwnd = [KsWin]::Find([uint32]$ProcessId)
if ($hwnd -eq [IntPtr]::Zero) { throw "The game (process $ProcessId) has no visible window." }
if ([KsWin]::IsIconic($hwnd)) { throw "The game's window is minimized: restore it to take a picture." }
$rc = New-Object KsWin+RECT
[void][KsWin]::GetClientRect($hwnd, [ref]$rc)
$w = $rc.R - $rc.L; $h = $rc.B - $rc.T
if ($w -le 0 -or $h -le 0) { throw "The game's window has no size." }

function Test-Blank([System.Drawing.Bitmap]$b) {
    for ($i = 1; $i -lt 12; $i++) {
        for ($j = 1; $j -lt 8; $j++) {
            $c = $b.GetPixel([int]($b.Width * $i / 12), [int]($b.Height * $j / 8))
            if (($c.R + $c.G + $c.B) -gt 24) { return $false }
        }
    }
    return $true
}

$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
$ok = [KsWin]::PrintWindow($hwnd, $hdc, 3)  # PW_CLIENTONLY | PW_RENDERFULLCONTENT
$g.ReleaseHdc($hdc)
$how = 'window'
if (-not $ok -or (Test-Blank $bmp)) {
    $pt = New-Object KsWin+POINT
    [void][KsWin]::ClientToScreen($hwnd, [ref]$pt)
    $g.CopyFromScreen($pt.X, $pt.Y, 0, 0, (New-Object System.Drawing.Size $w, $h))
    $how = 'screen'
}
$g.Dispose()

# A game that isn't DPI-aware draws a smaller picture than its window on a scaled display (3072 wide in a 3840 window
# at 125%), and PrintWindow hands that picture over as it is, in the top left: only that part is kept.
$sw = $w; $sh = $h
if ($how -eq 'window') {
    try {
        $winDpi = [KsWin]::GetDpiForWindow($hwnd)
        $mx = [uint32]0; $my = [uint32]0
        $mon = [KsWin]::MonitorFromWindow($hwnd, 2)
        if ($winDpi -gt 0 -and [KsWin]::GetDpiForMonitor($mon, 0, [ref]$mx, [ref]$my) -eq 0 -and $mx -gt $winDpi) {
            $cw = [int][Math]::Round($w * $winDpi / [double]$mx); $ch = [int][Math]::Round($h * $winDpi / [double]$mx)
            # Only when the rest really is empty (a layer may draw the full window after all).
            $edge = $bmp.GetPixel([Math]::Min($w - 1, $cw + [int](($w - $cw) / 2)), [int]($ch / 2))
            if (($edge.R + $edge.G + $edge.B) -eq 0) { $sw = $cw; $sh = $ch }
        }
    } catch { }
}
$scale = [Math]::Min(1.0, $MaxWidth / [double]$sw)
$nw = [int]($sw * $scale); $nh = [int]($sh * $scale)
$small = New-Object System.Drawing.Bitmap $nw, $nh
$g2 = [System.Drawing.Graphics]::FromImage($small)
$g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g2.DrawImage($bmp, (New-Object System.Drawing.Rectangle 0, 0, $nw, $nh), (New-Object System.Drawing.Rectangle 0, 0, $sw, $sh), [System.Drawing.GraphicsUnit]::Pixel)
$g2.Dispose()
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 82L
$small.Save($Out, $codec, $params)
$small.Dispose(); $bmp.Dispose()
if ($how -eq 'screen') {
    Write-Output "Game window ${w}x${h}, shown at ${nw}x${nh}. Copied from the screen (the window couldn't be read directly), so anything covering the game is in the picture."
} else {
    Write-Output "Game window ${w}x${h}, shown at ${nw}x${nh}."
}
