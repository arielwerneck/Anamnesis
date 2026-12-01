param(
    [string]$OutputPath = (Join-Path $PSScriptRoot "anamnesis.ico")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

function New-AnamnesisIconPngBytes([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [Math]::Max(1, [int][Math]::Round($size * 0.06))
    $rectSize = $size - ($pad * 2)
    $radius = [Math]::Max(3, [int][Math]::Round($size * 0.22))

    # Rounded background rectangle
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $radius * 2
    $path.AddArc($pad, $pad, $d, $d, 180, 90)
    $path.AddArc($pad + $rectSize - $d, $pad, $d, $d, 270, 90)
    $path.AddArc($pad + $rectSize - $d, $pad + $rectSize - $d, $d, $d, 0, 90)
    $path.AddArc($pad, $pad + $rectSize - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.Point(0, 0)),
        (New-Object System.Drawing.Point($size, $size)),
        [System.Drawing.Color]::FromArgb(255, 16, 24, 38),
        [System.Drawing.Color]::FromArgb(255, 9, 13, 20)
    )
    $g.FillPath($bgBrush, $path)

    $borderWidth = [Math]::Max(1.0, $size * 0.035)
    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(220, 56, 189, 248), $borderWidth)
    $g.DrawPath($borderPen, $path)

    # Geometric A glyph
    $stroke = [Math]::Max(1.8, $size * 0.11)
    $markPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 56, 189, 248), $stroke)
    $markPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $markPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

    $top = [float]($size * 0.24)
    $bottom = [float]($size * 0.74)
    $left = [float]($size * 0.26)
    $center = [float]($size * 0.50)
    $right = [float]($size * 0.74)
    $barY = [float]($size * 0.56)
    $g.DrawLine($markPen, $left, $bottom, $center, $top)
    $g.DrawLine($markPen, $center, $top, $right, $bottom)
    $g.DrawLine($markPen, [float]($size * 0.36), $barY, [float]($size * 0.64), $barY)

    # Emerald active indicator dot in bottom-right
    if ($size -ge 24) {
        $dotSize = [float]($size * 0.13)
        $dotX = [float]($size * 0.73)
        $dotY = [float]($size * 0.71)
        $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 34, 197, 94))
        $g.FillEllipse($dotBrush, $dotX, $dotY, $dotSize, $dotSize)
        $dotBrush.Dispose()
    }

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()

    $ms.Dispose()
    $markPen.Dispose()
    $borderPen.Dispose()
    $bgBrush.Dispose()
    $path.Dispose()
    $g.Dispose()
    $bmp.Dispose()
    return $bytes
}

$sizes = @(16, 32, 48, 256)
$images = @()
foreach ($s in $sizes) {
    $images += ,@($s, (New-AnamnesisIconPngBytes $s))
}

$outDir = Split-Path -Parent $OutputPath
if ($outDir -and -not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}

$fs = [System.IO.File]::Create($OutputPath)
$bw = New-Object System.IO.BinaryWriter($fs)

# ICONDIR header
$bw.Write([UInt16]0)             # Reserved
$bw.Write([UInt16]1)             # Type = ICO
$bw.Write([UInt16]$images.Count) # Image count

$offset = 6 + (16 * $images.Count)
foreach ($entry in $images) {
    $sz = [int]$entry[0]
    $data = [byte[]]$entry[1]
    $dim = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }

    $bw.Write($dim)               # Width
    $bw.Write($dim)               # Height
    $bw.Write([byte]0)            # Color palette
    $bw.Write([byte]0)            # Reserved
    $bw.Write([UInt16]1)          # Color planes
    $bw.Write([UInt16]32)         # Bits per pixel
    $bw.Write([UInt32]$data.Length)
    $bw.Write([UInt32]$offset)
    $offset += $data.Length
}

foreach ($entry in $images) {
    $bw.Write([byte[]]$entry[1])
}

$bw.Flush()
$bw.Dispose()
$fs.Dispose()
Write-Output "Icone gerado em: $OutputPath"
