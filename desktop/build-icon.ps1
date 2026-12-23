param([Parameter(Mandatory)][string] $Output)

Add-Type -AssemblyName System.Drawing
$sizes = @(16, 20, 24, 32, 40, 48, 64, 128, 256)
$images = [System.Collections.Generic.List[byte[]]]::new()

foreach ($size in $sizes) {
    $bitmap = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $background = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $sheet = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $brush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(96, 64, 206))
    $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(248, 246, 255), 1.7)
    $encoded = [System.IO.MemoryStream]::new()
    try {
        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $graphics.ScaleTransform($size / 40.0, $size / 40.0)
        $background.AddArc(1, 1, 22, 22, 180, 90)
        $background.AddArc(17, 1, 22, 22, 270, 90)
        $background.AddArc(17, 17, 22, 22, 0, 90)
        $background.AddArc(1, 17, 22, 22, 90, 90)
        $background.CloseFigure()
        $graphics.FillPath($brush, $background)
        $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
        $pen.StartCap = $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $sheet.AddLines([System.Drawing.PointF[]]@((New-Object System.Drawing.PointF(12, 10)), (New-Object System.Drawing.PointF(22, 10)), (New-Object System.Drawing.PointF(28, 16)), (New-Object System.Drawing.PointF(28, 30)), (New-Object System.Drawing.PointF(12, 30))))
        $sheet.CloseFigure()
        $graphics.DrawPath($pen, $sheet)
        $graphics.DrawLine($pen, 22, 10, 22, 16)
        $graphics.DrawLine($pen, 22, 16, 28, 16)
        $graphics.DrawLine($pen, 16.5, 22, 23.5, 22)
        $graphics.DrawLine($pen, 16.5, 26, 21.5, 26)
        $bitmap.Save($encoded, [System.Drawing.Imaging.ImageFormat]::Png)
        $images.Add($encoded.ToArray())
    } finally {
        $encoded.Dispose()
        $pen.Dispose()
        $brush.Dispose()
        $sheet.Dispose()
        $background.Dispose()
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}

$stream = [System.IO.File]::Create($Output)
$writer = [System.IO.BinaryWriter]::new($stream)
try {
    $writer.Write([UInt16]0)
    $writer.Write([UInt16]1)
    $writer.Write([UInt16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($i = 0; $i -lt $sizes.Count; $i++) {
        $side = [byte]($sizes[$i] % 256)
        $writer.Write($side)
        $writer.Write($side)
        $writer.Write([byte]0)
        $writer.Write([byte]0)
        $writer.Write([UInt16]1)
        $writer.Write([UInt16]32)
        $writer.Write([UInt32]$images[$i].Length)
        $writer.Write([UInt32]$offset)
        $offset += $images[$i].Length
    }
    foreach ($image in $images) { $writer.Write($image) }
} finally {
    $writer.Dispose()
}
