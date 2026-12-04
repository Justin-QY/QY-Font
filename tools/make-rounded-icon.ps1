param(
  [Parameter(Mandatory = $true)][string]$Source,
  [Parameter(Mandatory = $true)][string]$OutDir,
  [double]$RadiusRatio = 0.22
)

Add-Type -AssemblyName System.Drawing

$sizes = @(16, 24, 32, 48, 64, 128, 256, 512)
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$srcImage = [System.Drawing.Image]::FromFile($Source)
try {
  foreach ($size in $sizes) {
    # Render large, then downsample so the rounded edge is anti-aliased.
    $big = $size * 4
    $canvas = New-Object System.Drawing.Bitmap($big, $big, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($canvas)
    try {
      $g.Clear([System.Drawing.Color]::FromArgb(0, 255, 255, 255))
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

      $r = [double]$big * $RadiusRatio
      $d = $r * 2
      $path = New-Object System.Drawing.Drawing2D.GraphicsPath
      try {
        $path.AddArc(0, 0, $d, $d, 180, 90)
        $path.AddArc($big - $d, 0, $d, $d, 270, 90)
        $path.AddArc($big - $d, $big - $d, $d, $d, 0, 90)
        $path.AddArc(0, $big - $d, $d, $d, 90, 90)
        $path.CloseFigure()
        $g.SetClip($path)
        $g.DrawImage($srcImage, (New-Object System.Drawing.Rectangle(0, 0, $big, $big)))
      } finally {
        $path.Dispose()
      }
    } finally {
      $g.Dispose()
    }

    $target = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $tg = [System.Drawing.Graphics]::FromImage($target)
    try {
      $tg.Clear([System.Drawing.Color]::Transparent)
      $tg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $tg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $tg.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      $tg.DrawImage($canvas, (New-Object System.Drawing.Rectangle(0, 0, $size, $size)))
    } finally {
      $tg.Dispose()
    }
    $target.Save((Join-Path $OutDir ("icon-{0}.png" -f $size)), [System.Drawing.Imaging.ImageFormat]::Png)
    $target.Dispose()
    $canvas.Dispose()
    Write-Output ("generated {0}x{0}" -f $size)
  }
} finally {
  $srcImage.Dispose()
}
