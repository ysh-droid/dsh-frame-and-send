param(
  [int]$MaxNodes = 300,
  [int]$MaxMs = 1600,
  [int]$DocLimit = 2000,
  [long]$Hwnd = 0,
  [string]$Rect = '',
  [switch]$Fast
)

# 前台窗口 + UI Automation 文本采集
# -Rect 'x,y,w,h'（屏幕坐标）：只保留与该矩形相交的 Document/Edit 全文，
# 避免把整个侧栏的长文塞进 prompt。
# 输出：单行 JSON（UTF-8），供 Node 侧 JSON.parse
$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase

if (-not ('DbWin32' -as [type])) {
  Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DbWin32 {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextLengthW(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@
}

$result = [ordered]@{
  ok      = $true
  hwnd    = 0
  pid     = 0
  process = ''
  exe     = ''
  title   = ''
  className = ''
  bounds  = $null
  url     = ''
  selection = ''
  documentText = ''
  nodeCount = 0
  elements = @()
  windows = @()
  rect    = $Rect
  note    = ''
  error   = ''
}

$rectFilter = $null
if ($Rect) {
  $rp = $Rect -split ','
  if ($rp.Count -ge 4) {
    $rectFilter = @{ x = [int]$rp[0]; y = [int]$rp[1]; w = [int]$rp[2]; h = [int]$rp[3] }
  } else {
    $result.note = 'rect unparsable: ' + $Rect
  }
}

function Test-RectIntersect($a, $b) {
  if ($null -eq $a -or $null -eq $b) { return $false }
  $aw = [double]$a.Width
  $ah = [double]$a.Height
  if ($aw -le 0 -or $ah -le 0) { return $false }
  $aRight = [double]$a.X + $aw
  $aBottom = [double]$a.Y + $ah
  $bRight = [double]$b.x + [double]$b.w
  $bBottom = [double]$b.y + [double]$b.h
  if ($aRight -le $b.x) { return $false }
  if ($a.X -ge $bRight) { return $false }
  if ($aBottom -le $b.y) { return $false }
  if ($a.Y -ge $bBottom) { return $false }
  return $true
}

try {
  # 热键按下瞬间由 Node 侧把前台窗口 hwnd 传进来，避免覆盖层自己变成前台窗口。
  # 显式传 -Hwnd 0 表示「这次没有窗口可查」，直接回 note；不传才回退到前台窗口。
  $hwndGiven = $PSBoundParameters.ContainsKey('Hwnd')
  $h = [IntPtr]::Zero
  if ($hwndGiven -and $Hwnd -eq 0) {
    $h = [IntPtr]::Zero
  } elseif ($Hwnd -ne 0) {
    $h = [IntPtr]$Hwnd
  } else {
    $h = [DbWin32]::GetForegroundWindow()
  }

  if ($h -eq [IntPtr]::Zero -or -not [DbWin32]::IsWindow($h)) {
    if ($hwndGiven) { $result.note = 'no window to inspect (hwnd 0)' }
    else { $result.note = 'no foreground window' }
    $result.hwnd = 0
    $h = [IntPtr]::Zero
  } else {
    $result.hwnd = [long]$h
    $sb = New-Object System.Text.StringBuilder 1024
    [void][DbWin32]::GetWindowTextW($h, $sb, $sb.Capacity)
    $result.title = $sb.ToString()

    $cb = New-Object System.Text.StringBuilder 256
    [void][DbWin32]::GetClassNameW($h, $cb, $cb.Capacity)
    $result.className = $cb.ToString()

    $r = New-Object DbWin32+RECT
    if ([DbWin32]::GetWindowRect($h, [ref]$r)) {
      $result.bounds = [ordered]@{ x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top) }
    }

    [uint32]$wpid = 0
    [void][DbWin32]::GetWindowThreadProcessId($h, [ref]$wpid)
    $result.pid = [int]$wpid
    $proc = Get-Process -Id $wpid -ErrorAction SilentlyContinue
    if ($proc) {
      $result.process = $proc.ProcessName
      try { $result.exe = $proc.Path } catch { }
    }
  }

  # ---- UI Automation 遍历（限节点数 / 限时间） ----
  $root = $null
  if (-not $Fast -and $h -ne [IntPtr]::Zero) {
    try { $root = [System.Windows.Automation.AutomationElement]::FromHandle($h) } catch { $root = $null }
  }
  if (-not $root -and $h -eq [IntPtr]::Zero) {
    if (-not $result.note) { $result.note = 'no window to inspect' }
  }
  if ($root) {
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $queue = New-Object System.Collections.ArrayList
    [void]$queue.Add(@{ el = $root; depth = 0 })
    $nodes = New-Object System.Collections.ArrayList
    $bestDoc = ''
    $docHits = 0
    $url = ''
    $cursorIndex = 0

    while ($cursorIndex -lt $queue.Count -and $nodes.Count -lt $MaxNodes -and $sw.ElapsedMilliseconds -lt $MaxMs) {
      $item = $queue[$cursorIndex]
      $cursorIndex++
      $el = $item.el
      if (-not $el) { continue }

      $ct = ''
      try { $ct = ($el.Current.ControlType.ProgrammaticName -replace '^ControlType\.', '') } catch { continue }
      $nm = ''
      try { $nm = [string]$el.Current.Name } catch { }

      $val = ''
      try {
        $vp = $null
        if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
          $val = [string]$vp.Current.Value
        }
      } catch { }

      $bounds = $null
      $br = $null
      try {
        $br = $el.Current.BoundingRectangle
        if ($br.Width -gt 0 -and $br.Height -gt 0) {
          $bounds = [ordered]@{ x = [int]$br.X; y = [int]$br.Y; w = [int]$br.Width; h = [int]$br.Height }
        }
      } catch { $br = $null }

      # 地址栏 / URL 识别
      if (-not $url) {
        if ($val -match '^(https?|file)://') { $url = $val }
        elseif ($ct -eq 'Edit' -and $nm -match '(?i)address|地址|search|搜索|url|omnibox') {
          if ($val -match '^(https?|file)://' -or $val -match '^[\w.-]+\.[a-z]{2,}(/|$)') { $url = $val }
        }
      }

      # 文档/编辑区全文（含滚动出去的部分）
      # 带 -Rect 时只认与之相交的 Document/Edit，别把整条侧栏拖进来。
      $wantDoc = $false
      if ($ct -eq 'Document' -or $ct -eq 'Edit') {
        $wantDoc = $true
      } elseif ($null -eq $rectFilter -and $ct -eq 'Pane') {
        $wantDoc = $true
      }
      if ($wantDoc) {
        $hit = $true
        if ($rectFilter) { $hit = (Test-RectIntersect $br $rectFilter) }
        if ($hit) {
          # 只对与 rect 相交的 Document/Edit 取全文（.NET UIA 没有 RangeFromPoint，
          # Chromium 这类整窗只有一个 Document 的应用仍然只能拿到整页文本）。
          $txt = ''
          try {
            $tp = $null
            if ($el.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$tp)) {
              $txt = [string]$tp.DocumentRange.GetText($DocLimit)
            }
          } catch { $txt = '' }
          if ($txt -and $txt.Length -gt 0) {
            $docHits++
            if ($txt.Length -gt $bestDoc.Length) { $bestDoc = $txt }
          }
        }
      }

      if ($nm -or $val) {
        $entry = [ordered]@{ type = $ct }
        if ($nm) { $entry.name = if ($nm.Length -gt 240) { $nm.Substring(0, 240) } else { $nm } }
        if ($val) { $entry.value = if ($val.Length -gt 400) { $val.Substring(0, 400) } else { $val } }
        if ($bounds) { $entry.bounds = $bounds }
        if ($nm -or $val) { [void]$nodes.Add($entry) }
      }

      # 入队子节点
      try {
        $child = $walker.GetFirstChild($el)
        $guard = 0
        while ($child -and $guard -lt 400) {
          [void]$queue.Add(@{ el = $child; depth = $item.depth + 1 })
          $child = $walker.GetNextSibling($child)
          $guard++
        }
      } catch { }
    }

    $result.nodeCount = $nodes.Count
    if ($nodes.Count -gt 90) { $result.elements = @($nodes[0..89]) } else { $result.elements = @($nodes) }
    $result.documentText = $bestDoc
    if ($url) { $result.url = $url }
    if ($rectFilter -and $docHits -eq 0) {
      $result.note = 'no Document/Edit intersects rect'
    } elseif ($rectFilter -and $docHits -gt 0) {
      $result.note = 'documentText from ' + $docHits + ' Document/Edit intersecting rect'
    }

    # 当前选中文本
    try {
      $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
      if ($focused) {
        $tp2 = $null
        if ($focused.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$tp2)) {
          $ranges = $tp2.GetSelection()
          $sel = ''
          foreach ($rg in $ranges) { $sel += $rg.GetText(1500) }
          if ($sel) { $result.selection = $sel }
        }
      }
    } catch { }

    # 地址栏兜底：从元素里找 Edit 值
    if (-not $result.url) {
      foreach ($n in $nodes) {
        if ($n.type -eq 'Edit' -and $n.value -and ($n.value -match '^(https?|file)://')) { $result.url = $n.value; break }
      }
    }
  }
} catch {
  $result.ok = $false
  $result.error = $_.Exception.Message
}

# 可见窗口列表（EnumWindows，Z 序，最前面的在前）
try {
  $script:winList = New-Object System.Collections.ArrayList
  $cbW = [DbWin32+EnumWindowsProc]{
    param([IntPtr]$h, [IntPtr]$l)
    try {
      if ($script:winList.Count -ge 18) { return $false }
      if (-not [DbWin32]::IsWindowVisible($h)) { return $true }
      if (-not [DbWin32]::IsWindow($h)) { return $true }
      $len = [DbWin32]::GetWindowTextLengthW($h)
      if ($len -le 0) { return $true }
      $sb = New-Object System.Text.StringBuilder ($len + 2)
      [void][DbWin32]::GetWindowTextW($h, $sb, $sb.Capacity)
      $t = $sb.ToString()
      if (-not $t) { return $true }
      $cbCls = New-Object System.Text.StringBuilder 256
      [void][DbWin32]::GetClassNameW($h, $cbCls, $cbCls.Capacity)
      $cls = $cbCls.ToString()
      if ($cls -match '^WindowsForms10') { return $true }
      [uint32]$wpid = 0
      [void][DbWin32]::GetWindowThreadProcessId($h, [ref]$wpid)
      $pname = ''
      try { $pname = (Get-Process -Id $wpid -ErrorAction SilentlyContinue).ProcessName } catch { }
      $r = New-Object DbWin32+RECT
      $b = $null
      if ([DbWin32]::GetWindowRect($h, [ref]$r)) { $b = @{ x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top) } }
      [void]$script:winList.Add([ordered]@{
          title   = if ($t.Length -gt 200) { $t.Substring(0, 200) } else { $t }
          process = $pname
          pid     = [int]$wpid
          hwnd    = [long]$h
          bounds  = $b
        })
    } catch { }
    return $true
  }
  [void][DbWin32]::EnumWindows($cbW, [IntPtr]::Zero)
  $result.windows = @($script:winList)
} catch {
  if (-not $result.note) { $result.note = 'window enum failed: ' + $_.Exception.Message }
}

$result | ConvertTo-Json -Depth 8 -Compress
