param([string]$Out)
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force $Out | Out-Null

function C($hex) { [System.Drawing.ColorTranslator]::FromHtml($hex) }

function New-Art($key, $title, $view, $c1, $c2, $shape, $accent = '#f4e3b5', $w = 600, $h = 750) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAlias'
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point 0, $h), (C $c1), (C $c2))
  $g.FillRectangle($bg, 0, 0, $w, $h)
  $dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(215, 20, 14, 10))
  $acc = New-Object System.Drawing.SolidBrush (C $accent)
  $glow = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(70, 255, 240, 200))
  $cx = $w / 2
  switch ($shape) {
    'figure' {
      $g.FillEllipse($glow, $cx - 190, 120, 380, 380)
      $narrow = if ($view -match 'Side') { 0.6 } else { 1 }
      $hw = 55 * $narrow
      $g.FillEllipse($dark, $cx - $hw, 150, $hw * 2, 120)
      $body = @((New-Object System.Drawing.PointF ($cx - 70 * $narrow), 280), (New-Object System.Drawing.PointF ($cx + 70 * $narrow), 280),
        (New-Object System.Drawing.PointF ($cx + 150 * $narrow), 640), (New-Object System.Drawing.PointF ($cx - 150 * $narrow), 640))
      $g.FillPolygon($dark, $body)
      $g.FillPolygon($acc, @((New-Object System.Drawing.PointF ($cx - 60 * $narrow), 300), (New-Object System.Drawing.PointF ($cx + 60 * $narrow), 300),
          (New-Object System.Drawing.PointF ($cx + 20 * $narrow), 360), (New-Object System.Drawing.PointF ($cx - 20 * $narrow), 360)))
      if ($view -match 'Close') { $g.FillEllipse($acc, $cx - 15, 200, 30, 12) }
    }
    'landscape' {
      $g.FillEllipse($glow, $w - 230, 90, 150, 150)
      $g.FillPolygon($dark, @((New-Object System.Drawing.PointF 0, 560), (New-Object System.Drawing.PointF 150, 330), (New-Object System.Drawing.PointF 280, 500),
          (New-Object System.Drawing.PointF 420, 280), (New-Object System.Drawing.PointF $w, 520), (New-Object System.Drawing.PointF $w, $h), (New-Object System.Drawing.PointF 0, $h)))
      for ($i = 0; $i -lt 5; $i++) { $g.FillRectangle($acc, 120 + $i * 80, 560 - ($i % 3) * 30, 30, 80 + ($i % 3) * 30) }
    }
    'creature' {
      $g.FillEllipse($glow, $cx - 220, 160, 440, 440)
      $g.FillPolygon($dark, @((New-Object System.Drawing.PointF ($cx - 40), 380), (New-Object System.Drawing.PointF ($cx - 280), 200), (New-Object System.Drawing.PointF ($cx - 160), 420)))
      $g.FillPolygon($dark, @((New-Object System.Drawing.PointF ($cx + 40), 380), (New-Object System.Drawing.PointF ($cx + 280), 200), (New-Object System.Drawing.PointF ($cx + 160), 420)))
      $g.FillEllipse($dark, $cx - 110, 340, 220, 190)
      $g.FillEllipse($dark, $cx - 50, 270, 100, 90)
      $g.FillEllipse($acc, $cx - 28, 300, 16, 10); $g.FillEllipse($acc, $cx + 12, 300, 16, 10)
    }
    'object' {
      $g.FillEllipse($glow, $cx - 180, 200, 360, 360)
      $g.FillPolygon($acc, @((New-Object System.Drawing.PointF ($cx - 150), 470), (New-Object System.Drawing.PointF ($cx - 150), 330), (New-Object System.Drawing.PointF ($cx - 75), 410),
          (New-Object System.Drawing.PointF $cx, 290), (New-Object System.Drawing.PointF ($cx + 75), 410), (New-Object System.Drawing.PointF ($cx + 150), 330), (New-Object System.Drawing.PointF ($cx + 150), 470)))
      $g.FillEllipse((New-Object System.Drawing.SolidBrush (C '#c0392b')), $cx - 22, 400, 44, 44)
      if ($view -match 'Shattered') { $pen = New-Object System.Drawing.Pen ((C '#1a1210'), 6); $g.DrawLine($pen, $cx - 40, 300, $cx + 30, 470); $g.DrawLine($pen, $cx + 60, 330, $cx - 10, 420) }
    }
    'scene' {
      $g.FillEllipse($glow, $cx - 90, 120, 180, 180)
      $g.FillRectangle($dark, 0, 520, $w, $h - 520)
      foreach ($x in 180, 300, 420) { $g.FillEllipse($dark, $x - 22, 380, 44, 44); $g.FillRectangle($dark, $x - 26, 420, 52, 110) }
      $g.FillRectangle($acc, 0, 515, $w, 6)
    }
  }
  $f1 = New-Object System.Drawing.Font('Palatino Linotype', 30, [System.Drawing.FontStyle]::Bold)
  $f2 = New-Object System.Drawing.Font('Palatino Linotype', 18, [System.Drawing.FontStyle]::Italic)
  $fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'
  $white = New-Object System.Drawing.SolidBrush (C '#fbf1dc')
  $g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(150, 0, 0, 0))), 0, $h - 110, $w, 110)
  $g.DrawString($title, $f1, $white, (New-Object System.Drawing.RectangleF 0, ($h - 100), $w, 50), $fmt)
  $g.DrawString("$view - placeholder art", $f2, $white, (New-Object System.Drawing.RectangleF 0, ($h - 50), $w, 40), $fmt)
  $bmp.Save((Join-Path $Out "$key.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

# key, title, view, color top, color bottom, shape, accent
$specs = @(
  @('kael-scout-front', 'Kael Ardent', 'Scout Leathers - Front', '#5b4a3a', '#1f1a14', 'figure', '#8a6d3b'),
  @('kael-scout-side', 'Kael Ardent', 'Scout Leathers - Side', '#5b4a3a', '#1f1a14', 'figure', '#8a6d3b'),
  @('kael-regalia-front', 'Kael Ardent', 'Coronation Regalia - Front', '#7a1f1f', '#2a0d0d', 'figure', '#e3b341'),
  @('kael-regalia-close', 'Kael Ardent', 'Close-up', '#7a1f1f', '#2a0d0d', 'figure', '#e3b341'),
  @('lyra-robes-front', 'Lyra Venn', 'Wayfarer Robes - Front', '#2e5e4e', '#0f2420', 'figure', '#9fd8c3'),
  @('lyra-robes-back', 'Lyra Venn', 'Wayfarer Robes - Back', '#2e5e4e', '#0f2420', 'figure', '#9fd8c3'),
  @('lyra-gown-front', 'Lyra Venn', 'Moonlit Gown - Front', '#2b3570', '#0d1030', 'figure', '#d6dcff'),
  @('tamsin-front', 'Brother Tamsin', 'Front', '#6b5b3e', '#241d12', 'figure', '#c9a24a'),
  @('tamsin-side', 'Brother Tamsin', 'Side', '#6b5b3e', '#241d12', 'figure', '#c9a24a'),
  @('morwenna-front', 'Queen Morwenna', 'Ashen Gown - Front', '#3a3a3a', '#0b0b0b', 'figure', '#b33a3a'),
  @('morwenna-close', 'Queen Morwenna', 'Close-up', '#3a3a3a', '#0b0b0b', 'figure', '#b33a3a'),
  @('humans', 'Humans', 'Reference', '#8a7356', '#2d241a', 'figure', '#d9b77e'),
  @('elves', 'Sylvari Elves', 'Reference', '#3f6e4a', '#122018', 'figure', '#b7e4a8'),
  @('dwarves', 'Stonekin Dwarves', 'Reference', '#6e6258', '#211c18', 'figure', '#c98a4a'),
  @('ashborn', 'Ashborn', 'Reference', '#8a3b1d', '#250e06', 'figure', '#ffb347'),
  @('drake-adult', 'Ashwing Drake', 'Adult', '#9a4a1c', '#2a1006', 'creature', '#ffd27a'),
  @('drake-hatchling', 'Ashwing Drake', 'Hatchling', '#b06a3c', '#3a1d0e', 'creature', '#ffe2a8'),
  @('gloomstalker', 'Gloomstalker', 'Front', '#2c3b34', '#070b09', 'creature', '#7dffb0'),
  @('emberhold-wide', 'Emberhold', 'Establishing shot', '#c4693a', '#2b1209', 'landscape', '#f2c14e'),
  @('emberhold-throne', 'Emberhold', 'Throne Hall', '#5e1f1f', '#180808', 'landscape', '#e3b341'),
  @('emberhold-market', 'Emberhold', 'Lower Market', '#a8743e', '#2d1c0c', 'landscape', '#ffcf7a'),
  @('whisperwood', 'Whisperwood', 'Wide shot', '#35553a', '#0b150c', 'landscape', '#a9e2a0'),
  @('cinder-peaks', 'Cinder Peaks', 'Wide shot', '#5a4a4a', '#140c0c', 'landscape', '#ff7a4a'),
  @('ashen-court', 'The Ashen Court', 'Emblem', '#3a3a3a', '#0b0b0b', 'object', '#b33a3a'),
  @('quiet-flame', 'Order of the Quiet Flame', 'Emblem', '#4a3f2a', '#15110a', 'object', '#f2d58a'),
  @('crown-intact', 'The Ember Crown', 'Intact', '#5a2a12', '#140804', 'object', '#e3b341'),
  @('crown-shattered', 'The Ember Crown', 'Shattered', '#3a2a22', '#0c0806', 'object', '#9c8550'),
  @('emberweaving', 'Emberweaving', 'Concept art', '#a33b12', '#200803', 'creature', '#ffcf5a'),
  @('ithra', 'Ithra, the Last Flame', 'Concept art', '#c25a1c', '#2a0e04', 'figure', '#fff0b0'),
  @('scene1', 'Smoke over Emberhold', 'Establishing shot', '#a8552a', '#1d0b05', 'scene', '#f2c14e'),
  @('scene2', 'Into the Whisperwood', 'Wide shot', '#2f4f35', '#09130a', 'scene', '#a9e2a0'),
  @('scene3', 'The Monk''s Bargain', 'Medium shot', '#5a4a30', '#17120a', 'scene', '#c9a24a'),
  @('scene4', 'Crown of Ash', 'Climax', '#6e1a12', '#140404', 'scene', '#ff8a4a')
)
foreach ($s in $specs) { New-Art @s }
"made $($specs.Count) images"

