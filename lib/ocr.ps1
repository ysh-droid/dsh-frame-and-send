param(
  [Parameter(Mandatory = $true)][string]$Path,
  [string]$Language = '',
  [int]$MaxChars = 8000,
  [int]$MaxMs = 8000
)

# 本地离线 OCR（Windows.Media.Ocr / WinRT），不联网、不吃大模型额度。
# -MaxMs 是整条流水线的总 deadline（默认 8s，别和宿主 20s 抢跑）。
# 2x 放大后再识别，lines[].rect 会除回原图坐标。
# 输出单行 JSON：{ ok, engine, scale, elapsedMs, lines:[{text,x,y,w,h}], text, error }

$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

$out = [ordered]@{
  ok = $false
  engine = ''
  scale = 1.0
  elapsedMs = 0
  lines = @()
  text = ''
  error = ''
}

$script:sw = [System.Diagnostics.Stopwatch]::StartNew()
$script:budget = $MaxMs
if ($script:budget -le 0) { $script:budget = 100 }
$script:asTaskGeneric = $null

if (-not (Test-Path -LiteralPath $Path)) {
  $out.error = 'file not found'
  $out | ConvertTo-Json -Depth 6 -Compress
  exit 0
}

function Get-Remaining {
  $r = $script:budget - $script:sw.ElapsedMilliseconds
  if ($r -le 150) { throw ('ocr deadline exceeded (' + $script:budget + 'ms)') }
  return [int]$r
}

function Await($WinRtTask, $ResultType) {
  $asTask = $script:asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $ms = Get-Remaining
  [void]$netTask.Wait($ms)
  if (-not $netTask.IsCompleted) { throw ('winrt step timeout after ' + $ms + 'ms') }
  if ($netTask.IsFaulted) { throw $netTask.Exception.GetBaseException().Message }
  return $netTask.Result
}

# CJK 之间 OCR 常常插空格；全角标点两侧的空格、全角冒号统一清掉。
function Convert-OcrText([string]$t) {
  if (-not $t) { return $t }
  $r = [regex]::Replace($t, '(?<=[\u4e00-\u9fff])[ \t]+(?=[\u4e00-\u9fff])', '')
  $r = [regex]::Replace($r, '[ \t]+(?=[\u3000-\u303f\uff00-\uff60\uffe0-\uffef])', '')
  $r = [regex]::Replace($r, '(?<=[\u3000-\u303f\uff00-\uff60\uffe0-\uffef])[ \t]+', '')
  $r = [regex]::Replace($r, '[ \t]+(?=[:\uff1a])', '')
  $r = [regex]::Replace($r, '(?<=[:\uff1a])[ \t]+', '')
  $r = $r -replace '\uff1a', ':'
  return $r
}

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime

  $script:asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
  if (-not $script:asTaskGeneric) { throw 'AsTask reflection failed' }

  [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.BitmapTransform, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.BitmapAlphaMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.BitmapInterpolationMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.ExifOrientationMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.ColorManagementMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
  [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
  [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime] | Out-Null

  if ($Language) {
    $lang = New-Object Windows.Globalization.Language $Language
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
  } else {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  }
  if (-not $engine) {
    $out.error = 'no ocr engine for installed languages'
    $out.elapsedMs = [int]$script:sw.ElapsedMilliseconds
    $out | ConvertTo-Json -Depth 6 -Compress
    exit 0
  }
  $out.engine = $engine.RecognizerLanguage.LanguageTag

  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])

  # ---- 2x upscale, clamped into OcrEngine.MaxImageDimension ----
  $scaleX = 1.0
  $scaleY = 1.0
  $bitmap = $null
  try {
    $maxDim = [double][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
    $pw = [double]$decoder.PixelWidth
    $ph = [double]$decoder.PixelHeight
    if ($pw -lt 1 -or $ph -lt 1) { throw 'decoder returned empty bitmap' }
    $tw = [Math]::Round($pw * 2.0)
    $th = [Math]::Round($ph * 2.0)
    $longest = [Math]::Max($tw, $th)
    if ($longest -gt $maxDim) {
      $factor = $maxDim / $longest
      $tw = [Math]::Round($tw * $factor)
      $th = [Math]::Round($th * $factor)
    }
    if ($tw -lt 1) { $tw = 1 }
    if ($th -lt 1) { $th = 1 }
    $scaleX = [double]$tw / $pw
    $scaleY = [double]$th / $ph

    $transform = New-Object Windows.Graphics.Imaging.BitmapTransform
    $transform.ScaledWidth = [uint32]$tw
    $transform.ScaledHeight = [uint32]$th
    $transform.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Linear

    $bitmap = Await ($decoder.GetSoftwareBitmapAsync(
        [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
        [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied,
        $transform,
        [Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation,
        [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $out.scale = [Math]::Round($scaleX, 3)
  } catch {
    # 放大失败就退回原始位图，坐标按 1:1 处理
    $scaleX = 1.0
    $scaleY = 1.0
    $out.scale = 1.0
    $out.error = 'upscale skipped: ' + $_.Exception.Message
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  }
  if (-not $bitmap) { throw 'no software bitmap' }

  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

  $lines = New-Object System.Collections.ArrayList
  $texts = New-Object System.Collections.ArrayList
  $totalChars = 0
  foreach ($line in $result.Lines) {
    $words = @($line.Words)
    if ($words.Count -gt 0) {
      $xs = $words | ForEach-Object { $_.BoundingRect.X }
      $ys = $words | ForEach-Object { $_.BoundingRect.Y }
      $x2 = $words | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width }
      $y2 = $words | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height }
      $minX = ($xs | Measure-Object -Minimum).Minimum
      $minY = ($ys | Measure-Object -Minimum).Minimum
      $maxX = ($x2 | Measure-Object -Maximum).Maximum
      $maxY = ($y2 | Measure-Object -Maximum).Maximum
      # 除掉放大倍数，回到原图坐标
      $rect = [ordered]@{
        x = [int][Math]::Round($minX / $scaleX)
        y = [int][Math]::Round($minY / $scaleY)
        w = [int][Math]::Round(($maxX - $minX) / $scaleX)
        h = [int][Math]::Round(($maxY - $minY) / $scaleY)
      }
    } else {
      $rect = $null
    }
    $txt = Convert-OcrText ([string]$line.Text)
    [void]$lines.Add([ordered]@{ text = $txt; rect = $rect })
    [void]$texts.Add($txt)
    $totalChars += $txt.Length
    if ($totalChars -gt $MaxChars) { break }
  }

  $out.lines = @($lines)
  $joined = ($texts -join "`n").Trim()
  if ($joined.Length -gt $MaxChars) { $joined = $joined.Substring(0, $MaxChars) }
  $out.text = $joined
  $out.ok = $true
} catch {
  if (-not $out.error) { $out.error = $_.Exception.Message }
  elseif ($out.error -notmatch [regex]::Escape($_.Exception.Message)) { $out.error = $out.error + ' | ' + $_.Exception.Message }
}

$out.elapsedMs = [int]$script:sw.ElapsedMilliseconds
$out | ConvertTo-Json -Depth 6 -Compress
