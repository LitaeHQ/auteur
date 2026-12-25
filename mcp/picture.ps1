# Auteur MCP - makes one PNG of an exact size for a game texture, from a picture file, a flat colour or a text.
# Reads one JSON object from standard input:
#   out, width, height   the PNG to write
#   box                  [x, y, w, h] in pixels: the part of the texture the surface shows; the rest is filled from its edge
#   turned               true when the surface shows its texture turned a quarter to the right
#   aspect               width / height of that part as it is seen in the world (a texture is often stretched onto it)
#   file, fit            a picture (PNG, JPEG, BMP, GIF, TIFF); cover | contain | stretch
#   background, color    "#RRGGBB"
#   text, font, bold     words, wrapped and made as large as fits; \n starts a new line
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
$q = [Console]::In.ReadToEnd() | ConvertFrom-Json
$bmp = New-Object System.Drawing.Bitmap ([int]$q.width), ([int]$q.height), ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'; $g.TextRenderingHint = 'AntiAliasGridFit'
$back = [System.Drawing.ColorTranslator]::FromHtml($(if ($q.background) { $q.background } else { '#FFFFFF' }))
$g.Clear($back)
$bx, $by, $bw, $bh = $q.box | ForEach-Object { [double]$_ }
# Drawn in a space with square pixels as seen in the world, then stretched into the box.
$seenH = 1000.0; $seenW = $seenH * [double]$q.aspect
if ($q.turned) {
    # The surface shows its texture turned a quarter to the right, so it is drawn turned to the left.
    $g.Transform = New-Object System.Drawing.Drawing2D.Matrix 0, ([float](-$bh / $seenW)), ([float]($bw / $seenH)), 0, ([float]$bx), ([float]($by + $bh))
} else {
    $g.TranslateTransform([float]$bx, [float]$by); $g.ScaleTransform([float]($bw / $seenW), [float]($bh / $seenH))
}
if ($q.file) {
    $img = [System.Drawing.Image]::FromFile($q.file)
    try {
        $sx = $seenW / $img.Width; $sy = $seenH / $img.Height
        if ($q.fit -eq 'contain') { $sx = $sy = [Math]::Min($sx, $sy) } elseif ($q.fit -ne 'stretch') { $sx = $sy = [Math]::Max($sx, $sy) }
        $w = $img.Width * $sx; $h = $img.Height * $sy
        $edge = New-Object System.Drawing.Imaging.ImageAttributes
        $edge.SetWrapMode('TileFlipXY')
        $points = [System.Drawing.PointF[]]@(
            (New-Object System.Drawing.PointF ([float](($seenW - $w) / 2)), ([float](($seenH - $h) / 2))),
            (New-Object System.Drawing.PointF ([float](($seenW + $w) / 2)), ([float](($seenH - $h) / 2))),
            (New-Object System.Drawing.PointF ([float](($seenW - $w) / 2)), ([float](($seenH + $h) / 2))))
        $all = New-Object System.Drawing.RectangleF 0, 0, $img.Width, $img.Height
        $g.DrawImage($img, $points, $all, [System.Drawing.GraphicsUnit]::Pixel, $edge)
    } finally { $img.Dispose() }
}
if ($q.text) {
    $format = New-Object System.Drawing.StringFormat
    $format.Alignment = 'Center'; $format.LineAlignment = 'Center'
    $style = if ($q.bold -eq $false) { [System.Drawing.FontStyle]::Regular } else { [System.Drawing.FontStyle]::Bold }
    $name = if ($q.font) { $q.font } else { 'Arial' }
    $room = New-Object System.Drawing.SizeF ([float]($seenW * 0.9)), ([float]($seenH * 0.9))
    # The largest size at which every word stays whole and the text fits.
    $lo = 8.0; $hi = $seenH
    $words = $q.text -split '\s+' | Where-Object { $_ }
    for ($i = 0; $i -lt 14; $i++) {
        $mid = ($lo + $hi) / 2
        $font = New-Object System.Drawing.Font $name, ([float]$mid), $style, ([System.Drawing.GraphicsUnit]::Pixel)
        $m = $g.MeasureString($q.text, $font, [int]$room.Width, $format)
        $wide = ($words | ForEach-Object { $g.MeasureString($_, $font).Width } | Measure-Object -Maximum).Maximum
        if ($m.Height -le $room.Height -and $wide -le $room.Width) { $lo = $mid } else { $hi = $mid }
        $font.Dispose()
    }
    $font = New-Object System.Drawing.Font $name, ([float]$lo), $style, ([System.Drawing.GraphicsUnit]::Pixel)
    $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($(if ($q.color) { $q.color } else { '#111111' })))
    $rect = New-Object System.Drawing.RectangleF ([float]($seenW * 0.05)), ([float]($seenH * 0.05)), $room.Width, $room.Height
    $g.DrawString($q.text, $font, $brush, $rect, $format)
    $font.Dispose(); $brush.Dispose()
}
$g.Dispose()
$bmp.Save($q.out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
'ok'
