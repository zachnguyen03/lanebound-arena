$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$cwdCandidate = Join-Path (Get-Location).Path "apps\moba-exhibition"
if (Test-Path (Join-Path $cwdCandidate "assets-generated")) {
  $AppRoot = $cwdCandidate
} elseif ($PSScriptRoot) {
  $AppRoot = Split-Path -Parent $PSScriptRoot
} else {
  throw "Could not locate apps/moba-exhibition root directory."
}

$SrcRoot = Join-Path $AppRoot "assets-generated"
$DstRoot = Join-Path $AppRoot "src\assets\moba"

function Ensure-ParentDir([string]$path) {
  $dir = Split-Path -Parent $path
  if (-not (Test-Path $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
}

function Set-HighQuality([System.Drawing.Graphics]$g) {
  $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
}

function New-ImageAttributes() {
  $ia = New-Object System.Drawing.Imaging.ImageAttributes
  $ia.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
  return $ia
}

function Save-Png([System.Drawing.Bitmap]$bmp, [string]$outPath) {
  Ensure-ParentDir $outPath
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
}

function Save-Jpeg([System.Drawing.Bitmap]$bmp, [string]$outPath, [long]$quality = 90) {
  Ensure-ParentDir $outPath
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
    Where-Object { $_.MimeType -eq "image/jpeg" } |
    Select-Object -First 1
  $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter(
    [System.Drawing.Imaging.Encoder]::Quality,
    $quality
  )
  try {
    $bmp.Save($outPath, $codec, $encParams)
  } finally {
    $encParams.Dispose()
  }
}

function Read-BitmapAlphaBytes([System.Drawing.Bitmap]$bmp) {
  $rect = New-Object System.Drawing.Rectangle(0, 0, $bmp.Width, $bmp.Height)
  $data = $bmp.LockBits(
    $rect,
    [System.Drawing.Imaging.ImageLockMode]::ReadOnly,
    [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
  )
  try {
    $stride = [Math]::Abs($data.Stride)
    $bytes = New-Object byte[] ($stride * $bmp.Height)
    [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)
    return @{
      Bytes = $bytes
      Stride = $stride
      Width = $bmp.Width
      Height = $bmp.Height
    }
  } finally {
    $bmp.UnlockBits($data)
  }
}

function Get-AlphaBoundsFromBuffer(
  $buf,
  [int]$rx,
  [int]$ry,
  [int]$rw,
  [int]$rh,
  [byte]$alphaThreshold = 16
) {
  $bytes = $buf.Bytes
  $stride = $buf.Stride
  $minX = $rw
  $minY = $rh
  $maxX = -1
  $maxY = -1

  for ($y = 0; $y -lt $rh; $y++) {
    $rowOffset = ($ry + $y) * $stride + ($rx * 4) + 3
    for ($x = 0; $x -lt $rw; $x++) {
      if ($bytes[$rowOffset + ($x * 4)] -gt $alphaThreshold) {
        if ($x -lt $minX) { $minX = $x }
        if ($x -gt $maxX) { $maxX = $x }
        if ($y -lt $minY) { $minY = $y }
        if ($y -gt $maxY) { $maxY = $y }
      }
    }
  }

  if ($maxX -lt $minX -or $maxY -lt $minY) {
    return New-Object System.Drawing.Rectangle($rx, $ry, $rw, $rh)
  }

  return New-Object System.Drawing.Rectangle(
    ($rx + $minX),
    ($ry + $minY),
    ($maxX - $minX + 1),
    ($maxY - $minY + 1)
  )
}

function Render-Fitted(
  [System.Drawing.Bitmap]$src,
  [System.Drawing.Rectangle]$crop,
  [int]$outW,
  [int]$outH,
  [double]$padFrac = 0.0,
  [double]$bottomAnchorFrac = 0.0
) {
  $out = New-Object System.Drawing.Bitmap($outW, $outH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($out)
  $ia = New-ImageAttributes
  try {
    $g.Clear([System.Drawing.Color]::Transparent)
    Set-HighQuality $g

    $availW = [double]$outW * (1.0 - 2.0 * $padFrac)
    $availH = if ($bottomAnchorFrac -gt 0.0) {
      [double]$outH * ($bottomAnchorFrac - $padFrac)
    } else {
      [double]$outH * (1.0 - 2.0 * $padFrac)
    }

    $scale = [Math]::Min($availW / [double]$crop.Width, $availH / [double]$crop.Height)
    $drawW = [Math]::Max(1, [int][Math]::Round($crop.Width * $scale))
    $drawH = [Math]::Max(1, [int][Math]::Round($crop.Height * $scale))
    $drawX = [int][Math]::Round(($outW - $drawW) / 2.0)
    $drawY = if ($bottomAnchorFrac -gt 0.0) {
      [int][Math]::Round(($outH * $bottomAnchorFrac) - $drawH)
    } else {
      [int][Math]::Round(($outH - $drawH) / 2.0)
    }

    $dstRect = New-Object System.Drawing.Rectangle($drawX, $drawY, $drawW, $drawH)
    $g.DrawImage($src, $dstRect, $crop.X, $crop.Y, $crop.Width, $crop.Height, [System.Drawing.GraphicsUnit]::Pixel, $ia)
    return $out
  } finally {
    $ia.Dispose()
    $g.Dispose()
  }
}

$script:ExportCount = 0

function Export-MapJpeg([string]$relSrc, [string]$relDst, [int]$w, [int]$h, [long]$quality = 90) {
  $srcPath = Join-Path $SrcRoot $relSrc
  $dstPath = Join-Path $DstRoot $relDst
  $src = [System.Drawing.Bitmap]::FromFile($srcPath)
  $out = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($out)
  $ia = New-ImageAttributes
  try {
    Set-HighQuality $g
    $dstRect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
    $g.DrawImage($src, $dstRect, 0, 0, $src.Width, $src.Height, [System.Drawing.GraphicsUnit]::Pixel, $ia)
    Save-Jpeg $out $dstPath $quality
    $script:ExportCount++
  } finally {
    $ia.Dispose()
    $g.Dispose()
    $out.Dispose()
    $src.Dispose()
  }
}

function Export-FullPng(
  [string]$relSrc,
  [string]$relDst,
  [int]$w,
  [int]$h,
  [switch]$Trim,
  [double]$Pad = 0.0,
  [double]$BottomAnchor = 0.0
) {
  $srcPath = Join-Path $SrcRoot $relSrc
  $dstPath = Join-Path $DstRoot $relDst
  $loaded = New-Object System.Drawing.Bitmap($srcPath)
  $src = New-Object System.Drawing.Bitmap($loaded.Width, $loaded.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $sg = [System.Drawing.Graphics]::FromImage($src)
  try {
    $sg.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
    $sg.DrawImage($loaded, 0, 0, $loaded.Width, $loaded.Height)
  } finally {
    $sg.Dispose()
    $loaded.Dispose()
  }

  try {
    $crop = if ($Trim) {
      $buf = Read-BitmapAlphaBytes $src
      Get-AlphaBoundsFromBuffer $buf 0 0 $src.Width $src.Height 16
    } else {
      New-Object System.Drawing.Rectangle(0, 0, $src.Width, $src.Height)
    }
    $out = Render-Fitted $src $crop $w $h $Pad $BottomAnchor
    try {
      Save-Png $out $dstPath
      $script:ExportCount++
    } finally {
      $out.Dispose()
    }
  } finally {
    $src.Dispose()
  }
}

function Export-GridPng(
  [string]$relSrc,
  [int]$cols,
  [int]$rows,
  [string[]]$relDsts,
  [int]$w,
  [int]$h,
  [switch]$Trim,
  [double]$Pad = 0.0,
  [double]$BottomAnchor = 0.0
) {
  if ($relDsts.Count -ne ($cols * $rows)) {
    throw "Grid destination count ($($relDsts.Count)) does not match ${cols}x${rows} for $relSrc"
  }

  $srcPath = Join-Path $SrcRoot $relSrc
  $loaded = New-Object System.Drawing.Bitmap($srcPath)
  $src = New-Object System.Drawing.Bitmap($loaded.Width, $loaded.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $sg = [System.Drawing.Graphics]::FromImage($src)
  try {
    $sg.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
    $sg.DrawImage($loaded, 0, 0, $loaded.Width, $loaded.Height)
  } finally {
    $sg.Dispose()
    $loaded.Dispose()
  }

  try {
    $buf = if ($Trim) { Read-BitmapAlphaBytes $src } else { $null }
    $idx = 0
    for ($r = 0; $r -lt $rows; $r++) {
      $y0 = [int][Math]::Floor($r * $src.Height / [double]$rows)
      $y1 = [int][Math]::Floor(($r + 1) * $src.Height / [double]$rows)
      $ch = $y1 - $y0
      for ($c = 0; $c -lt $cols; $c++) {
        $x0 = [int][Math]::Floor($c * $src.Width / [double]$cols)
        $x1 = [int][Math]::Floor(($c + 1) * $src.Width / [double]$cols)
        $cw = $x1 - $x0

        $crop = if ($Trim) {
          Get-AlphaBoundsFromBuffer $buf $x0 $y0 $cw $ch 16
        } else {
          New-Object System.Drawing.Rectangle($x0, $y0, $cw, $ch)
        }

        $out = Render-Fitted $src $crop $w $h $Pad $BottomAnchor
        try {
          Save-Png $out (Join-Path $DstRoot $relDsts[$idx])
          $script:ExportCount++
        } finally {
          $out.Dispose()
        }
        $idx++
      }
    }
  } finally {
    $src.Dispose()
  }
}

function Copy-ExactAsset([string]$relSrc, [string]$relDst) {
  $srcPath = Join-Path $SrcRoot $relSrc
  $dstPath = Join-Path $DstRoot $relDst
  Ensure-ParentDir $dstPath
  Copy-Item -Path $srcPath -Destination $dstPath -Force
  $script:ExportCount++
}

# Clean output directory for deterministic export
if (Test-Path $DstRoot) {
  Remove-Item -Path $DstRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $DstRoot -Force | Out-Null

# 1. Terrain
Write-Host "Exporting terrain..."
Export-MapJpeg "01-terrain\map-sanctum-citadel-bare.png" "terrain\map-bare.jpg" 2048 2048 90
Export-FullPng "01-terrain\terrain-canopy-tree-cluster.png" "terrain\canopy-tree.png" 512 512
Export-FullPng "01-terrain\terrain-canopy-stone-arch.png" "terrain\canopy-arch.png" 512 512
Export-GridPng "01-terrain\decal-river-sheet.png" 2 2 @(
  "terrain\decal-river-0.png",
  "terrain\decal-river-1.png",
  "terrain\decal-river-2.png",
  "terrain\decal-river-3.png"
) 256 256
Export-GridPng "01-terrain\decal-jungle-ground-sheet.png" 2 2 @(
  "terrain\decal-jungle-0.png",
  "terrain\decal-jungle-1.png",
  "terrain\decal-jungle-2.png",
  "terrain\decal-jungle-3.png"
) 256 256
Export-GridPng "01-terrain\brush-patch-sheet.png" 2 2 @(
  "terrain\brush-0.png",
  "terrain\brush-1.png",
  "terrain\brush-2.png",
  "terrain\brush-3.png"
) 256 256

# 2. Structures
Write-Host "Exporting structures..."
foreach ($team in @("blue", "red")) {
  foreach ($tier in @("outer", "inner")) {
    Export-GridPng "04-structures\structure-$team-$tier-tower-sheet.png" 3 1 @(
      "structures\tower-$team-$tier-intact.png",
      "structures\tower-$team-$tier-damaged.png",
      "structures\tower-$team-$tier-destroyed.png"
    ) 256 256 -Trim -Pad 0.06 -BottomAnchor 0.88
  }

  Export-GridPng "04-structures\structure-$team-nexus-sheet.png" 2 2 @(
    "structures\nexus-$team-intact.png",
    "structures\nexus-$team-damaged.png",
    "structures\nexus-$team-exposed.png",
    "structures\nexus-$team-destroyed.png"
  ) 384 384 -Trim -Pad 0.06

  Export-GridPng "08-inhibitors-wards\structure-$team-inhibitor-sheet.png" 2 2 @(
    "structures\inhibitor-$team-intact.png",
    "structures\inhibitor-$team-damaged.png",
    "structures\inhibitor-$team-destroyed.png",
    "structures\inhibitor-$team-respawn.png"
  ) 256 256 -Trim -Pad 0.06
}

# 3. Jungle Camps
Write-Host "Exporting jungle camps..."
Export-FullPng "02-jungle-camps\camp-sentinel-idle.png" "camps\sentinel.png" 256 256 -Trim -Pad 0.06
Export-FullPng "02-jungle-camps\camp-bramble-brute-idle.png" "camps\bramble.png" 256 256 -Trim -Pad 0.06
Export-FullPng "02-jungle-camps\camp-wolf-pack-idle.png" "camps\wolves.png" 256 256 -Trim -Pad 0.06
Export-FullPng "02-jungle-camps\camp-raptor-swarm-idle.png" "camps\raptors.png" 256 256 -Trim -Pad 0.06
Export-FullPng "02-jungle-camps\camp-krug-duo-idle.png" "camps\krugs.png" 256 256 -Trim -Pad 0.06
Export-FullPng "02-jungle-camps\camp-scuttle-crab-idle.png" "camps\scuttle.png" 256 256 -Trim -Pad 0.06

# 4. Objectives
Write-Host "Exporting objectives..."
Export-FullPng "03-objectives\obj-dragon-idle.png" "objectives\dragon-idle.png" 384 384 -Trim -Pad 0.04
Export-FullPng "03-objectives\obj-dragon-attack.png" "objectives\dragon-attack.png" 384 384 -Trim -Pad 0.04
Export-FullPng "03-objectives\obj-baron-idle.png" "objectives\baron-idle.png" 384 384 -Trim -Pad 0.04
Export-FullPng "03-objectives\obj-baron-attack.png" "objectives\baron-attack.png" 384 384 -Trim -Pad 0.04

# 5. Wards
Write-Host "Exporting wards..."
Export-GridPng "08-inhibitors-wards\wards-sheet.png" 2 2 @(
  "wards\ward-blue-stealth.png",
  "wards\ward-red-stealth.png",
  "wards\ward-blue-control.png",
  "wards\ward-red-control.png"
) 128 128 -Trim -Pad 0.08

# 6. HUD Icons & Emblems
Write-Host "Exporting HUD icons & emblems..."
Export-FullPng "03-objectives\emblem-buff-dragon.png" "hud\emblem-dragon.png" 128 128 -Trim -Pad 0.06
Export-FullPng "03-objectives\emblem-buff-baron.png" "hud\emblem-baron.png" 128 128 -Trim -Pad 0.06
Export-GridPng "05-hud-icons\hud-icons-objectives-sheet.png" 2 2 @(
  "hud\icon-obj-dragon.png",
  "hud\icon-obj-baron.png",
  "hud\icon-buff-dragon.png",
  "hud\icon-buff-baron.png"
) 128 128 -Trim -Pad 0.08
Export-GridPng "05-hud-icons\hud-icons-structures-sheet.png" 2 2 @(
  "hud\icon-tower-blue.png",
  "hud\icon-tower-red.png",
  "hud\icon-nexus-blue.png",
  "hud\icon-nexus-red.png"
) 128 128 -Trim -Pad 0.08
Export-GridPng "05-hud-icons\hud-icons-camps-sheet.png" 3 2 @(
  "hud\icon-camp-sentinel.png",
  "hud\icon-camp-bramble.png",
  "hud\icon-camp-wolves.png",
  "hud\icon-camp-raptors.png",
  "hud\icon-camp-krugs.png",
  "hud\icon-camp-scuttle.png"
) 128 128 -Trim -Pad 0.08
Export-GridPng "08-inhibitors-wards\hud-icons-inhibitor-ward-sheet.png" 2 2 @(
  "hud\icon-inhibitor-blue.png",
  "hud\icon-inhibitor-red.png",
  "hud\icon-ward-stealth.png",
  "hud\icon-ward-control.png"
) 128 128 -Trim -Pad 0.08

# 7. Minimap
Write-Host "Exporting minimap..."
Copy-ExactAsset "07-minimap\minimap-terrain-512.png" "minimap\terrain-512.png"
Copy-ExactAsset "07-minimap\minimap-frame-512.png" "minimap\frame-512.png"

# 8. VFX Sheets
Write-Host "Exporting VFX sheets..."
Export-FullPng "06-vfx-sheets\vfx-impact-arcane-sheet.png" "vfx\impact-arcane.png" 1024 1024
Export-FullPng "06-vfx-sheets\vfx-impact-crimson-sheet.png" "vfx\impact-crimson.png" 1024 1024
Export-FullPng "06-vfx-sheets\vfx-slash-tide-smear-sheet.png" "vfx\slash-tide.png" 1024 1024
Export-FullPng "06-vfx-sheets\vfx-impact-stone-dust-sheet.png" "vfx\impact-stone.png" 1024 1024

Write-Host "Done! Exported $script:ExportCount files to $DstRoot"
