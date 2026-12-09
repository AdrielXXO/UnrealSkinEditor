# Genera build/icon.ico desde un dibujo simple (sin deps del proyecto).
Add-Type -AssemblyName System.Drawing

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$pngs = New-Object System.Collections.Generic.List[byte[]]
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

function New-AppBitmap([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.Clear([System.Drawing.Color]::FromArgb(255, 0x12, 0x12, 0x12))
  $accent = [System.Drawing.Color]::FromArgb(255, 0xa0, 0xff, 0x99)
  $dark = [System.Drawing.Color]::FromArgb(255, 0x12, 0x12, 0x12)
  $pad = [Math]::Max(1, [int]($size * 0.1875))
  $sq = $size - 2 * $pad
  $brush = New-Object System.Drawing.SolidBrush $accent
  $g.FillRectangle($brush, $pad, $pad, $sq, $sq)
  $brush.Dispose()
  $darkBrush = New-Object System.Drawing.SolidBrush $dark
  $cx = $size / 2.0
  $top = $pad + $sq * 0.22
  $bot = $pad + $sq * 0.78
  $left = $pad + $sq * 0.22
  $right = $pad + $sq * 0.78
  $pts = @(
    (New-Object System.Drawing.PointF $cx, $top),
    (New-Object System.Drawing.PointF $right, $bot),
    (New-Object System.Drawing.PointF $left, $bot)
  )
  $g.FillPolygon($darkBrush, $pts)
  $stemW = [Math]::Max(1, [int]($sq * 0.18))
  $stemH = [Math]::Max(1, [int]($sq * 0.28))
  $g.FillRectangle($darkBrush, [int]($cx - $stemW / 2), [int]($bot - $stemH), $stemW, $stemH)
  $darkBrush.Dispose()
  $g.Dispose()
  return $bmp
}

$msList = New-Object System.Collections.Generic.List[System.IO.MemoryStream]
foreach ($s in $sizes) {
  $bmp = New-AppBitmap $s
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $msList.Add($ms)
}

$outPath = Join-Path $root 'icon.ico'
$fs = [System.IO.File]::Open($outPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter $fs

# ICONDIR
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]$sizes.Count)

$offset = 6 + (16 * $sizes.Count)
$entries = @()
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $bytes = $msList[$i].ToArray()
  $s = $sizes[$i]
  $w = if ($s -ge 256) { 0 } else { $s }
  $h = $w
  $bw.Write([byte]$w)
  $bw.Write([byte]$h)
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]32)
  $bw.Write([UInt32]$bytes.Length)
  $bw.Write([UInt32]$offset)
  $entries += ,$bytes
  $offset += $bytes.Length
}

foreach ($bytes in $entries) {
  $bw.Write($bytes)
}

$bw.Flush()
$bw.Close()
$fs.Close()
foreach ($ms in $msList) { $ms.Dispose() }
Write-Host "Wrote $outPath"
