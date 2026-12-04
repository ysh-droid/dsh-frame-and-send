param(
  [string]$OutDir = '',
  [string]$Hotkey = 'Alt+Shift+B',
  [string]$Hotkeys = '',
  [string]$Lang = 'zh',
  [string]$Accent = '#ff4d4f',
  [double]$Dim = 0.45,
  [string]$HintText = '',
  [string]$Placeholder = '',
  [string]$TargetsFile = '',
  [string]$DefaultTarget = '',
  [string]$DefaultCwd = '',
  [switch]$AskPath,
  [string]$UiName = '',
  [double]$PanelOpacity = 0.96,
  [int]$PanelWidth = 660,
  [int]$PanelOffsetY = 12,
  [int]$PanelMemory = 1,
  [string]$PanelStateFile = '',
  [int]$InputHistory = 10,
  [string]$HistoryFile = '',
  [string]$KeyDispatch = 'Enter',
  [string]$KeyShot = 'Ctrl+T',
  [string]$KeyNote = 'Ctrl+A',
  [string]$KeyCycle = 'Tab',
  [string]$KeyCycleBack = 'Shift+Tab',
  [string]$KeyCancel = 'Esc',
  [string]$TriggerFile = '',
  [int]$ParentPid = 0,
  [string]$ProbeHotkey = '',
  [switch]$NoMutex,
  [switch]$Selftest,
  [string]$SelftestRect = '160,160,720,420'
)

# 框选直达 (Frame & Send) native helper.
# hotkey -> freeze screen -> frame a region -> one-line task. In the task box:
#   Enter dispatch | Ctrl+T another shot | Ctrl+A note | Tab switch chat | Esc cancel
# Keymap / panel geometry / opacity / history are all driven by parameters (see docs/spec-2026-12-04-v2.md).
# It only captures and interacts; no AI calls here.

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# DPI awareness must be claimed before any window exists.
if (-not ('DbNative' -as [type])) {
  Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

public static class DbNative {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLengthW(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}

public class DbOverlayForm : Form {
  public DbOverlayForm() {
    this.SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint, true);
    this.DoubleBuffered = true;
    this.ResizeRedraw = true;
    this.UpdateStyles();
  }
  protected override void OnPaintBackground(PaintEventArgs e) { }
}

// Task box: intercepts the configured "cycle target" chords before WinForms treats them
// as dialog keys, so Tab never has to be hard-coded anywhere in PowerShell.
public class DbTaskBox : TextBox {
  public int CycleVk = 0x09;
  public int CycleMods = 0;
  public int CycleBackVk = 0x09;
  public int CycleBackMods = 4;
  public event EventHandler CycleRequest;
  public event EventHandler CycleBackRequest;

  private static bool Match(Keys keyData, int vk, int mods) {
    if (vk == 0 && mods == 0) return false;
    if ((int)(keyData & Keys.KeyCode) != vk) return false;
    bool ctrl = (keyData & Keys.Control) == Keys.Control;
    bool alt = (keyData & Keys.Alt) == Keys.Alt;
    bool shift = (keyData & Keys.Shift) == Keys.Shift;
    if (ctrl != ((mods & 2) != 0)) return false;
    if (alt != ((mods & 1) != 0)) return false;
    if (shift != ((mods & 4) != 0)) return false;
    return true;
  }

  protected override bool ProcessCmdKey(ref Message msg, Keys keyData) {
    if (Match(keyData, this.CycleVk, this.CycleMods)) {
      EventHandler h = this.CycleRequest;
      if (h != null) { h(this, EventArgs.Empty); return true; }
    }
    if (Match(keyData, this.CycleBackVk, this.CycleBackMods)) {
      EventHandler h2 = this.CycleBackRequest;
      if (h2 != null) { h2(this, EventArgs.Empty); return true; }
    }
    return base.ProcessCmdKey(ref msg, keyData);
  }
}

public class DbHotkeyForm : Form {
  public const int WM_HOTKEY = 0x0312;
  public event EventHandler Pressed;
  public DbHotkeyForm() {
    this.Text = "frame-and-send-hotkey";
    this.ShowInTaskbar = false;
    this.FormBorderStyle = FormBorderStyle.None;
    this.WindowState = FormWindowState.Minimized;
    this.Opacity = 0;
  }
  protected override void SetVisibleCore(bool value) { base.SetVisibleCore(false); }
  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_HOTKEY) {
      EventHandler h = this.Pressed;
      if (h != null) { try { h(this, EventArgs.Empty); } catch { } }
      return;
    }
    base.WndProc(ref m);
  }
}
"@
}

$script:procDpiOk = $false
try { $script:procDpiOk = [DbNative]::SetProcessDpiAwarenessContext([IntPtr](-4)) } catch { $script:procDpiOk = $false }

# EnableVisualStyles must run before the first control is constructed, otherwise the
# themed TextBox drops EM_SETCUEBANNER (placeholder) silently.
[System.Windows.Forms.Application]::EnableVisualStyles()
try {
  [System.Windows.Forms.Application]::SetUnhandledExceptionMode([System.Windows.Forms.UnhandledExceptionMode]::CatchException)
} catch { }
[System.Windows.Forms.Application]::add_ThreadException({
    param($src, $ea)
    try { Emit ([ordered]@{ ok = $false; type = 'error'; error = ('ui exception: ' + $ea.Exception.Message) }) } catch { }
    try { Cleanup-Helper } catch { }
    try { [Environment]::Exit(2) } catch { }
  })

# ------------------------------------------------------------------- strings

# 语言码解析：host 原样传 -Lang，大小写不敏感，'_' 视同 '-'。
# zh-TW / zh_TW / zh-Hant / zh-HK → zh-TW；zh-CN / zh-Hans / zh-SG → zh；
# pt / ru / it 等未实现语言 → en；空或无法识别 → zh。
function Resolve-UiLang([string]$code) {
  $raw = ''
  if ($code) { $raw = [string]$code }
  $norm = $raw.Trim().ToLower() -replace '_', '-'
  if (-not $norm) { return 'zh' }
  if ($norm -eq 'zh' -or $norm -eq 'zh-cn' -or $norm -eq 'zh-sg' -or $norm -eq 'zh-hans' -or $norm -like 'zh-hans-*') { return 'zh' }
  if ($norm -eq 'zh-tw' -or $norm -eq 'zh-hk' -or $norm -eq 'zh-mo' -or $norm -eq 'zh-hant' -or $norm -like 'zh-hant-*' -or $norm -like 'zh-tw-*' -or $norm -like 'zh-hk-*') { return 'zh-TW' }
  if ($norm -eq 'en' -or $norm -like 'en-*') { return 'en' }
  if ($norm -eq 'ja' -or $norm -like 'ja-*') { return 'ja' }
  if ($norm -eq 'ko' -or $norm -like 'ko-*') { return 'ko' }
  if ($norm -eq 'es' -or $norm -like 'es-*') { return 'es' }
  if ($norm -eq 'fr' -or $norm -like 'fr-*') { return 'fr' }
  if ($norm -eq 'de' -or $norm -like 'de-*') { return 'de' }
  if ($norm -like 'zh-*') { return 'zh' }
  # 看起来像语言标签但没实现的（pt / ru / it / nl-BE …）统一走 en
  if ($norm -match '^[a-z]{2,3}$' -or $norm -match '^[a-z]{2,3}(-[a-z0-9]{2,8})+$') { return 'en' }
  return 'zh'
}
$script:uiLang = Resolve-UiLang $Lang

$UI = @{
  'zh' = @{
    overlayHint = '框选要直达的区域 · Esc 取消'
    placeholder = '说一句：查这个报错并修复 / 把这图表的数据提取成 CSV'
    panelTitle  = '框选直达'
    emptyHint   = '先写一句话（Esc 取消）'
    enterHint   = '{0} 派发 · {1} 再截一张 · {2} 加备注 · {3} 换对话 · {4} 取消'
    targetChip  = '目标：'
    noTarget    = '（默认：新建对话）'
    noteTitle   = '给上一张截图加备注'
    noteHint    = '{0} 保存备注 · {1} 取消'
    pathTitle   = '新对话工作目录'
    pathHint    = '{0} 用默认目录 · {1} 取消'
    shots       = '张'
    noteTag     = '备注：'
  }
  'zh-TW' = @{
    overlayHint = '框選要送出的區域 · Esc 取消'
    placeholder = '說一句：查這個錯誤並修好 / 把這張圖表的資料整理成 CSV'
    panelTitle  = '框選直送'
    emptyHint   = '先寫一句話（Esc 取消）'
    enterHint   = '{0} 送出 · {1} 再截一張 · {2} 加備註 · {3} 換對話 · {4} 取消'
    targetChip  = '目標：'
    noTarget    = '（預設：新對話）'
    noteTitle   = '為上一張截圖加備註'
    noteHint    = '{0} 儲存備註 · {1} 取消'
    pathTitle   = '新對話工作資料夾'
    pathHint    = '{0} 用預設資料夾 · {1} 取消'
    shots       = '張'
    noteTag     = '備註：'
  }
  'en' = @{
    overlayHint = 'Frame the area to send · Esc to cancel'
    placeholder = 'Say one line: fix this error / extract this chart to CSV'
    panelTitle  = 'Frame & Send'
    emptyHint   = 'Type a line first (Esc to cancel)'
    enterHint   = '{0} dispatch · {1} another shot · {2} note · {3} switch chat · {4} cancel'
    targetChip  = 'Target: '
    noTarget    = '(default: new chat)'
    noteTitle   = 'Note for the previous shot'
    noteHint    = '{0} to save · {1} to cancel'
    pathTitle   = 'Working directory for the new chat'
    pathHint    = '{0} keeps the default · {1} cancels'
    shots       = 'shots'
    noteTag     = 'note: '
  }
  'ja' = @{
    overlayHint = '範囲を選んで送信 · Esc でキャンセル'
    placeholder = 'ひとこと：このエラーを直して / このグラフを CSV にして'
    panelTitle  = '範囲を送信'
    emptyHint   = '先にひとこと入力（Esc でキャンセル）'
    enterHint   = '{0} 送信 · {1} もう一枚 · {2} メモ · {3} 会話を切替 · {4} キャンセル'
    targetChip  = '送信先：'
    noTarget    = '（既定：新しい会話）'
    noteTitle   = '前の画像にメモを追加'
    noteHint    = '{0} で保存 · {1} でキャンセル'
    pathTitle   = '新しい会話の作業フォルダー'
    pathHint    = '{0} で既定のフォルダー · {1} でキャンセル'
    shots       = '枚'
    noteTag     = 'メモ：'
  }
  'ko' = @{
    overlayHint = '보낼 영역을 선택하세요 · Esc 취소'
    placeholder = '한 줄로: 이 오류를 고쳐줘 / 이 차트를 CSV로'
    panelTitle  = '영역 전송'
    emptyHint   = '먼저 한 줄 입력하세요 (Esc 취소)'
    enterHint   = '{0} 전송 · {1} 한 장 더 · {2} 메모 · {3} 대화 전환 · {4} 취소'
    targetChip  = '대상: '
    noTarget    = '(기본: 새 대화)'
    noteTitle   = '이전 캡처에 메모'
    noteHint    = '{0} 저장 · {1} 취소'
    pathTitle   = '새 대화 작업 폴더'
    pathHint    = '{0} 기본 폴더 사용 · {1} 취소'
    shots       = '장'
    noteTag     = '메모: '
  }
  'es' = @{
    overlayHint = 'Selecciona la zona a enviar · Esc para cancelar'
    placeholder = 'Escribe una línea: corrige este error / pasa esta tabla a CSV'
    panelTitle  = 'Captura y envío'
    emptyHint   = 'Escribe una línea primero (Esc para cancelar)'
    enterHint   = '{0} enviar · {1} otra captura · {2} nota · {3} cambiar chat · {4} cancelar'
    targetChip  = 'Destino: '
    noTarget    = '(por defecto: chat nuevo)'
    noteTitle   = 'Nota para la captura anterior'
    noteHint    = '{0} para guardar · {1} para cancelar'
    pathTitle   = 'Carpeta del nuevo chat'
    pathHint    = '{0} usa la carpeta por defecto · {1} cancelar'
    shots       = 'capturas'
    noteTag     = 'nota: '
  }
  'fr' = @{
    overlayHint = 'Sélectionnez la zone à envoyer · Échap pour annuler'
    placeholder = 'Une ligne : corrige cette erreur / extrais ce tableau en CSV'
    panelTitle  = 'Capture & envoi'
    emptyHint   = 'Écrivez d''abord une ligne (Échap pour annuler)'
    enterHint   = '{0} envoyer · {1} une autre capture · {2} note · {3} changer de chat · {4} annuler'
    targetChip  = 'Cible : '
    noTarget    = '(par défaut : nouveau chat)'
    noteTitle   = 'Note pour la capture précédente'
    noteHint    = '{0} pour enregistrer · {1} pour annuler'
    pathTitle   = 'Dossier du nouveau chat'
    pathHint    = '{0} garde le dossier par défaut · {1} annuler'
    shots       = 'captures'
    noteTag     = 'note : '
  }
  'de' = @{
    overlayHint = 'Bereich zum Senden auswählen · Esc zum Abbrechen'
    placeholder = 'Eine Zeile: diesen Fehler beheben / diese Tabelle als CSV'
    panelTitle  = 'Auswahl senden'
    emptyHint   = 'Erst eine Zeile schreiben (Esc zum Abbrechen)'
    enterHint   = '{0} senden · {1} weitere Aufnahme · {2} Notiz · {3} Chat wechseln · {4} abbrechen'
    targetChip  = 'Ziel: '
    noTarget    = '(Standard: neuer Chat)'
    noteTitle   = 'Notiz zur letzten Aufnahme'
    noteHint    = '{0} speichern · {1} abbrechen'
    pathTitle   = 'Arbeitsordner für den neuen Chat'
    pathHint    = '{0} nutzt den Standardordner · {1} abbrechen'
    shots       = 'Aufnahmen'
    noteTag     = 'Notiz: '
  }
}

# 只有 1 张时用的单数形式（zh / zh-TW / ja / ko 不需要单复数）
$script:shotWordOne = @{ en = 'shot'; es = 'captura'; fr = 'capture'; de = 'Aufnahme' }

$script:ui = $UI[$script:uiLang]
if ($null -eq $script:ui) { $script:ui = $UI['zh'] }
if ($HintText) { $script:ui = $script:ui.Clone(); $script:ui.overlayHint = $HintText }
if ($Placeholder) { $script:ui = $script:ui.Clone(); $script:ui.placeholder = $Placeholder }
if ($UiName) { $script:ui = $script:ui.Clone(); $script:ui.panelTitle = $UiName }

$script:accentColor = [System.Drawing.Color]::FromArgb(255, 77, 79)
try {
  $hex = ($Accent -replace '#', '')
  if ($hex.Length -eq 6) {
    $script:accentColor = [System.Drawing.Color]::FromArgb(255,
      [Convert]::ToInt32($hex.Substring(0, 2), 16),
      [Convert]::ToInt32($hex.Substring(2, 2), 16),
      [Convert]::ToInt32($hex.Substring(4, 2), 16))
  }
} catch { }

$script:dimAlpha = [int]([Math]::Max(0.0, [Math]::Min(0.85, $Dim)) * 255)
$script:dimBrushColor = [System.Drawing.Color]::FromArgb($script:dimAlpha, 0, 0, 0)

# ------------------------------------------------------------------- helpers

function Emit($obj) {
  try {
    $json = $obj | ConvertTo-Json -Depth 12 -Compress
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
  } catch {
    try {
      [Console]::Out.WriteLine('{"ok":false,"type":"error","error":"emit failed"}')
      [Console]::Out.Flush()
    } catch { }
  }
}

function Log-Line($msg) {
  try {
    $dir = if ($OutDir) { $OutDir } else { $env:TEMP }
    Ensure-Dir $dir
    $line = "{0} {1}" -f (Get-Date -Format 'HH:mm:ss.fff'), $msg
    Add-Content -LiteralPath (Join-Path $dir 'helper.log') -Value $line -Encoding UTF8
  } catch { }
}

function Ensure-Dir($p) {
  if (-not $p) { return }
  try { if (-not (Test-Path -LiteralPath $p)) { New-Item -ItemType Directory -Path $p -Force | Out-Null } } catch { }
}

function Write-JsonFile($path, $obj) {
  try {
    $json = $obj | ConvertTo-Json -Depth 8 -Compress
    $enc = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($path, $json, $enc)
    return $true
  } catch {
    Log-Line ('json write failed ' + $path + ': ' + $_.Exception.Message)
    return $false
  }
}

$script:dpi = 1.0
function S([double]$v) { return [int][Math]::Round($v * $script:dpi) }
function F([double]$v) { return [single]([Math]::Round($v * $script:dpi, 1)) }

function Get-DpiScale {
  $scale = 1.0
  try {
    $g = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
    if ($g) {
      if ($g.DpiX -gt 0) { $scale = [double]$g.DpiX / 96.0 }
      $g.Dispose()
    }
  } catch { }
  if (-not ($scale -gt 0.1)) { $scale = 1.0 }
  if ($scale -lt 0.5) { $scale = 0.5 }
  if ($scale -gt 4.0) { $scale = 4.0 }
  return $scale
}

# ------------------------------------------------------------ key primitives

$script:vkNames = @{
  0x08 = 'Backspace'; 0x09 = 'Tab'; 0x0D = 'Enter'; 0x1B = 'Esc'; 0x20 = 'Space'
  0x21 = 'PageUp'; 0x22 = 'PageDown'; 0x23 = 'End'; 0x24 = 'Home'
  0x25 = 'Left'; 0x26 = 'Up'; 0x27 = 'Right'; 0x28 = 'Down'
  0x2D = 'Insert'; 0x2E = 'Delete'
}

function Get-VkName([int]$vk) {
  if ($script:vkNames.ContainsKey($vk)) { return [string]$script:vkNames[$vk] }
  if ($vk -ge 0x70 -and $vk -le 0x87) { return ('F' + [string]($vk - 0x70 + 1)) }
  if ($vk -ge 0x41 -and $vk -le 0x5A) { return [string][char]$vk }
  if ($vk -ge 0x30 -and $vk -le 0x39) { return [string][char]$vk }
  return ('VK' + $vk)
}

function Get-KeyLabel($combo) {
  if ($null -eq $combo) { return '' }
  if (-not $combo.ok) { if ($combo.label) { return [string]$combo.label } else { return '' } }
  $parts = @()
  if (($combo.mods -band 2) -ne 0) { $parts += 'Ctrl' }
  if (($combo.mods -band 1) -ne 0) { $parts += 'Alt' }
  if (($combo.mods -band 4) -ne 0) { $parts += 'Shift' }
  if (($combo.mods -band 8) -ne 0) { $parts += 'Win' }
  $parts += (Get-VkName ([int]$combo.vk))
  return ($parts -join '+')
}

function Parse-Hotkey([string]$text) {
  if (-not $text) { return $null }
  $mods = 0
  $vk = 0
  foreach ($raw in ($text -split '\+')) {
    $part = $raw.Trim()
    if (-not $part) { continue }
    switch -Regex ($part) {
      '^(?i)alt$' { $mods = $mods -bor 0x0001; continue }
      '^(?i)(ctrl|control)$' { $mods = $mods -bor 0x0002; continue }
      '^(?i)shift$' { $mods = $mods -bor 0x0004; continue }
      '^(?i)(win|meta)$' { $mods = $mods -bor 0x0008; continue }
      '^(?i)f([1-9]|1[0-9]|2[0-4])$' { $vk = 0x70 + ([int]$Matches[1] - 1); continue }
      '^(?i)[a-z]$' { $vk = [int][char]$part.ToUpper(); continue }
      '^[0-9]$' { $vk = 0x30 + [int]$part; continue }
      default { }
    }
  }
  if ($vk -eq 0) { return $null }
  $res = @{ name = ''; mods = $mods; vk = $vk; ok = $true; label = $text }
  $res.name = Get-KeyLabel $res
  return $res
}

function Test-HotkeyAllowed($combo) {
  if ($null -eq $combo) { return $false }
  if ($combo.mods -ne 0) { return $true }
  if ($combo.vk -ge 0x70 -and $combo.vk -le 0x87) { return $true }
  return $false
}

function Parse-KeyCombo([string]$text) {
  $res = @{ ok = $false; name = [string]$text; label = [string]$text; mods = 0; vk = 0 }
  if (-not $text) { return $res }
  $mods = 0
  $vk = 0
  foreach ($raw in ($text -split '\+')) {
    $part = $raw.Trim()
    if (-not $part) { continue }
    switch -Regex ($part) {
      '^(?i)(ctrl|control)$' { $mods = $mods -bor 0x0002; continue }
      '^(?i)alt$' { $mods = $mods -bor 0x0001; continue }
      '^(?i)shift$' { $mods = $mods -bor 0x0004; continue }
      '^(?i)(win|meta)$' { $mods = $mods -bor 0x0008; continue }
      '^(?i)(enter|return)$' { $vk = 0x0D; continue }
      '^(?i)esc(ape)?$' { $vk = 0x1B; continue }
      '^(?i)tab$' { $vk = 0x09; continue }
      '^(?i)space$' { $vk = 0x20; continue }
      '^(?i)up$' { $vk = 0x26; continue }
      '^(?i)down$' { $vk = 0x28; continue }
      '^(?i)left$' { $vk = 0x25; continue }
      '^(?i)right$' { $vk = 0x27; continue }
      '^(?i)home$' { $vk = 0x24; continue }
      '^(?i)end$' { $vk = 0x23; continue }
      '^(?i)(del|delete)$' { $vk = 0x2E; continue }
      '^(?i)(backspace|bs)$' { $vk = 0x08; continue }
      '^(?i)pageup$' { $vk = 0x21; continue }
      '^(?i)pagedown$' { $vk = 0x22; continue }
      '^(?i)f([1-9]|1[0-9]|2[0-4])$' { $vk = 0x70 + ([int]$Matches[1] - 1); continue }
      '^(?i)[a-z]$' { $vk = [int][char]$part.ToUpper(); continue }
      '^[0-9]$' { $vk = 0x30 + [int]$part; continue }
      default { }
    }
  }
  if ($vk -eq 0) { return $res }
  $res.vk = $vk
  $res.mods = $mods
  $res.ok = $true
  $res.name = Get-KeyLabel $res
  $res.label = $res.name
  return $res
}

function Get-KeyOrDefault([string]$text, [string]$fallback) {
  $c = Parse-KeyCombo $text
  if ($c.ok) { return $c }
  Log-Line ('keymap fallback: ' + $text + ' -> ' + $fallback)
  return (Parse-KeyCombo $fallback)
}

function Test-KeyCombo($ea, $combo) {
  if ($null -eq $combo) { return $false }
  if (-not $combo.ok) { return $false }
  if ([int]$ea.KeyCode -ne [int]$combo.vk) { return $false }
  if ([bool]$ea.Control -ne ((($combo.mods -band 0x0002) -ne 0))) { return $false }
  if ([bool]$ea.Alt -ne ((($combo.mods -band 0x0001) -ne 0))) { return $false }
  if ([bool]$ea.Shift -ne ((($combo.mods -band 0x0004) -ne 0))) { return $false }
  return $true
}

# --------------------------------------------------------------- win helpers

function Get-TargetWindowInfo([long]$hwnd) {
  $info = [ordered]@{ hwnd = $hwnd; title = ''; className = ''; pid = 0; bounds = $null }
  if ($hwnd -eq 0) { return $info }
  try {
    $sb = New-Object System.Text.StringBuilder 1024
    [void][DbNative]::GetWindowTextW([IntPtr]$hwnd, $sb, $sb.Capacity)
    $info.title = $sb.ToString()
    $cb = New-Object System.Text.StringBuilder 256
    [void][DbNative]::GetClassNameW([IntPtr]$hwnd, $cb, $cb.Capacity)
    $info.className = $cb.ToString()
    [uint32]$wpid = 0
    [void][DbNative]::GetWindowThreadProcessId([IntPtr]$hwnd, [ref]$wpid)
    $info.pid = [int]$wpid
    $r = New-Object DbNative+RECT
    if ([DbNative]::GetWindowRect([IntPtr]$hwnd, [ref]$r)) {
      $info.bounds = [ordered]@{ x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top) }
    }
  } catch { }
  return $info
}

function Save-Shot($bitmap, $rect, $dir, $name) {
  Ensure-Dir $dir
  $x = [int]$rect.X
  $y = [int]$rect.Y
  $w = [int]$rect.Width
  $h = [int]$rect.Height
  if ($x -lt 0) { $w = $w + $x; $x = 0 }
  if ($y -lt 0) { $h = $h + $y; $y = 0 }
  if (($x + $w) -gt $bitmap.Width) { $w = $bitmap.Width - $x }
  if (($y + $h) -gt $bitmap.Height) { $h = $bitmap.Height - $y }
  if ($w -lt 1 -or $h -lt 1) { throw 'crop rect outside bitmap' }
  $crop = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($crop)
  $src = New-Object System.Drawing.Rectangle $x, $y, $w, $h
  $dst = New-Object System.Drawing.Rectangle 0, 0, $w, $h
  $g.DrawImage($bitmap, $dst, $src, [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  $path = Join-Path $dir $name
  $crop.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $crop.Dispose()
  return $path
}

function Save-Screen($bitmap, $dir, $name) {
  Ensure-Dir $dir
  $path = Join-Path $dir $name
  $maxW = 1600
  if ($bitmap.Width -le $maxW) {
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    return $path
  }
  $scale = [double]$maxW / [double]$bitmap.Width
  $nw = [int]$maxW
  $nh = [int][Math]::Max(1, [Math]::Round($bitmap.Height * $scale))
  $small = New-Object System.Drawing.Bitmap $nw, $nh
  $g = [System.Drawing.Graphics]::FromImage($small)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.DrawImage($bitmap, 0, 0, $nw, $nh)
  $g.Dispose()
  $small.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $small.Dispose()
  return $path
}

function Get-VirtualBitmap {
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bmp = New-Object System.Drawing.Bitmap $vs.Width, $vs.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($vs.Left, $vs.Top, 0, 0, (New-Object System.Drawing.Size $vs.Width, $vs.Height))
  $g.Dispose()
  return @{ bitmap = $bmp; vs = $vs }
}

function Get-SelBox($a, $b) {
  $x = [Math]::Min($a.X, $b.X)
  $y = [Math]::Min($a.Y, $b.Y)
  $w = [Math]::Abs($a.X - $b.X)
  $h = [Math]::Abs($a.Y - $b.Y)
  return (New-Object System.Drawing.Rectangle ([int]$x), ([int]$y), ([int]$w), ([int]$h))
}

# -------------------------------------------------------------------- targets

function Load-Targets {
  $list = @()
  if ($TargetsFile -and (Test-Path -LiteralPath $TargetsFile)) {
    try {
      $parsed = Get-Content -LiteralPath $TargetsFile -Raw -Encoding UTF8 | ConvertFrom-Json
      foreach ($item in @($parsed)) {
        if ($item -and $item.id) {
          $list += [pscustomobject]@{ id = [string]$item.id; title = [string]$item.title; busy = [bool]$item.busy; live = [bool]$item.live }
        }
      }
    } catch { }
  }
  $script:targets = $list
  if ($script:targetIndex -ge $script:targets.Count) { $script:targetIndex = -1 }
}

function Get-TargetChipText {
  if ($script:targetIndex -lt 0 -or $script:targets.Count -eq 0) { return ($script:ui.targetChip + $script:ui.noTarget) }
  $t = $script:targets[$script:targetIndex]
  $title = [string]$t.title
  if ($title.Length -gt 26) { $title = $title.Substring(0, 25) + '…' }
  $mark = ''
  if ($t.busy) { $mark = ' *' }
  return ("{0}{1}{2}  ({3} {4}/{5})" -f $script:ui.targetChip, $title, $mark, (Get-KeyLabel $script:keys.cycle), ($script:targetIndex + 1), $script:targets.Count)
}

function Invoke-Cycle([int]$delta) {
  if ($script:targets.Count -eq 0) { return }
  if ($script:targetIndex -lt 0) {
    if ($delta -ge 0) { $script:targetIndex = 0 } else { $script:targetIndex = $script:targets.Count - 1 }
  } else {
    $script:targetIndex = $script:targetIndex + $delta
    if ($script:targetIndex -lt 0) { $script:targetIndex = $script:targets.Count - 1 }
    if ($script:targetIndex -ge $script:targets.Count) { $script:targetIndex = 0 }
  }
  if ($script:panelChip) {
    try { $script:panelChip.Text = Get-TargetChipText } catch { }
  }
}

# ------------------------------------------------------ panel state / history

function Get-PanelStatePath {
  if ($PanelStateFile) { return $PanelStateFile }
  $dir = if ($OutDir) { $OutDir } else { Join-Path $env:TEMP 'frame-and-send' }
  return (Join-Path $dir 'panel-pos.json')
}

function Get-HistoryPath {
  if ($HistoryFile) { return $HistoryFile }
  $dir = if ($OutDir) { $OutDir } else { Join-Path $env:TEMP 'frame-and-send' }
  return (Join-Path $dir 'input-history.json')
}

function Read-PanelPos {
  if ($PanelMemory -le 0) { return $null }
  $p = Get-PanelStatePath
  if (-not (Test-Path -LiteralPath $p)) { return $null }
  try {
    $obj = Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($null -eq $obj) { return $null }
    return @{ x = [int]$obj.x; y = [int]$obj.y }
  } catch {
    Log-Line ('panel-pos read failed: ' + $_.Exception.Message)
    return $null
  }
}

function Save-PanelPos($form) {
  if ($PanelMemory -le 0) { return }
  if ($null -eq $form) { return }
  $p = Get-PanelStatePath
  try {
    $parent = Split-Path -Parent $p
    if ($parent) { Ensure-Dir $parent }
    [void](Write-JsonFile $p ([ordered]@{ x = [int]$form.Left; y = [int]$form.Top }))
  } catch {
    Log-Line ('panel-pos save failed: ' + $_.Exception.Message)
  }
}

function Clamp-PanelPos($pos, $w, $h, $vs) {
  $x = [int]$pos.x
  $y = [int]$pos.y
  $maxX = $vs.Left + $vs.Width - $w
  $maxY = $vs.Top + $vs.Height - $h
  if ($x -gt $maxX) { $x = $maxX }
  if ($y -gt $maxY) { $y = $maxY }
  if ($x -lt $vs.Left) { $x = $vs.Left }
  if ($y -lt $vs.Top) { $y = $vs.Top }
  return @{ x = $x; y = $y }
}

function Read-History {
  $list = @()
  if ($InputHistory -le 0) { return $list }
  $p = Get-HistoryPath
  if (-not (Test-Path -LiteralPath $p)) { return $list }
  try {
    $parsed = Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($item in @($parsed)) {
      if ($item -is [string] -and $item.Trim()) { $list += $item }
    }
  } catch {
    Log-Line ('history read failed: ' + $_.Exception.Message)
  }
  if ($list.Count -gt $InputHistory) { $list = $list[0..($InputHistory - 1)] }
  return $list
}

function Save-History([string]$text) {
  if ($InputHistory -le 0) { return }
  $t = [string]$text
  if (-not $t) { return }
  $t = $t.Trim()
  if (-not $t) { return }
  $list = @()
  foreach ($item in $script:historyList) { if ($item -ne $t) { $list += $item } }
  $list = @($t) + $list
  if ($list.Count -gt $InputHistory) { $list = $list[0..($InputHistory - 1)] }
  $script:historyList = $list
  $p = Get-HistoryPath
  try {
    $parent = Split-Path -Parent $p
    if ($parent) { Ensure-Dir $parent }
    [void](Write-JsonFile $p @($list))
  } catch {
    Log-Line ('history save failed: ' + $_.Exception.Message)
  }
}

function Invoke-History([int]$delta) {
  if ($null -eq $script:panelBox) { return }
  if ($script:historyList.Count -eq 0) { return }
  $idx = $script:histIndex
  if ($idx -lt 0) {
    if ($delta -gt 0) {
      $script:histDraft = [string]$script:panelBox.Text
      $idx = 0
    } else {
      return
    }
  } else {
    $idx = $idx + $delta
  }
  if ($idx -ge $script:historyList.Count) { $idx = $script:historyList.Count - 1 }
  if ($idx -lt 0) {
    $script:histIndex = -1
    $script:panelBox.Text = [string]$script:histDraft
  } else {
    $script:histIndex = $idx
    $script:panelBox.Text = [string]$script:historyList[$idx]
  }
  $script:panelBox.SelectionStart = $script:panelBox.Text.Length
  $script:panelBox.SelectionLength = 0
}

# --------------------------------------------------------------------- panels

function New-Panel($x, $y, $w, $h) {
  $form = New-Object System.Windows.Forms.Form
  $form.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::None
  $form.FormBorderStyle = 'None'
  $form.StartPosition = 'Manual'
  $form.Bounds = New-Object System.Drawing.Rectangle $x, $y, $w, $h
  $form.BackColor = [System.Drawing.Color]::FromArgb(20, 21, 29)
  $form.TopMost = $true
  $form.ShowInTaskbar = $false
  $form.KeyPreview = $true
  $form.Text = 'FrameAndSend'
  $form.Add_Paint({
      param($sender, $e)
      try {
        $pen = New-Object System.Drawing.Pen $script:accentColor, (S 1)
        $e.Graphics.DrawRectangle($pen, 0, 0, ($sender.Width - 1), ($sender.Height - 1))
        $pen.Dispose()
      } catch { }
    })
  return $form
}

function Place-Panel($w, $h, $rectScreenX, $rectScreenY, $rectW, $rectH, $vs) {
  $gap = S($PanelOffsetY)
  if ($gap -lt 0) { $gap = 0 }
  $x = $rectScreenX
  $y = $rectScreenY + $rectH + $gap
  if (($y + $h) -gt ($vs.Top + $vs.Height)) { $y = $rectScreenY - $h - $gap }
  if ($y -lt $vs.Top) { $y = $vs.Top + $gap }
  if (($x + $w) -gt ($vs.Left + $vs.Width)) { $x = $vs.Left + $vs.Width - $w - $gap }
  if ($x -lt $vs.Left) { $x = $vs.Left + $gap }
  return @{ x = [int]$x; y = [int]$y }
}

# Drag anywhere except the text box: title row / hints / blank space.
function Add-DragTo($ctrl, [bool]$persist) {
  # The flag lives on the control itself: event handlers run outside this function's
  # scope, so a captured parameter would already be gone by the time the mouse moves.
  $ctrl.Tag = [bool]$persist
  $ctrl.Add_MouseDown({
      param($sender, $e)
      try {
        if ($e.Button -ne [System.Windows.Forms.MouseButtons]::Left) { return }
        $f = $script:dragForm
        if ($null -eq $f) { return }
        $wp = [System.Windows.Forms.Cursor]::Position
        $script:dragOffset = @{ x = ($wp.X - $f.Left); y = ($wp.Y - $f.Top) }
        $script:dragPersist = [bool]$sender.Tag
        $script:dragging = $true
      } catch { }
    })
  $ctrl.Add_MouseMove({
      param($sender, $e)
      try {
        if (-not $script:dragging) { return }
        $f = $script:dragForm
        if ($null -eq $f) { return }
        $wp = [System.Windows.Forms.Cursor]::Position
        $nx = $wp.X - $script:dragOffset.x
        $ny = $wp.Y - $script:dragOffset.y
        $f.Location = New-Object System.Drawing.Point ([int]$nx), ([int]$ny)
      } catch { }
    })
  $ctrl.Add_MouseUp({
      param($sender, $e)
      try {
        if (-not $script:dragging) { return }
        $script:dragging = $false
        if ($script:dragPersist) { Save-PanelPos $script:dragForm }
      } catch { }
    })
}

# --------------------------------------------------------------- region select

function Select-Region {
  $snap = Get-VirtualBitmap
  $vs = $snap.vs
  $bmp = $snap.bitmap
  $script:overlayBmp = $bmp
  Log-Line ('snapshot ' + $bmp.Width + 'x' + $bmp.Height)

  $overlay = New-Object DbOverlayForm
  $overlay.FormBorderStyle = 'None'
  $overlay.StartPosition = 'Manual'
  $overlay.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::None
  $overlay.Bounds = New-Object System.Drawing.Rectangle $vs.Left, $vs.Top, $vs.Width, $vs.Height
  $overlay.TopMost = $true
  $overlay.ShowInTaskbar = $false
  $overlay.Cursor = [System.Windows.Forms.Cursors]::Cross
  $overlay.KeyPreview = $true
  $script:ovForm = $overlay

  $script:selStart = $null
  $script:selEnd = $null
  $script:selDone = $false

  $script:dimBrush = New-Object System.Drawing.SolidBrush $script:dimBrushColor
  $script:selPen = New-Object System.Drawing.Pen $script:accentColor, (S 2)
  $script:hintFont = New-Object System.Drawing.Font('Microsoft YaHei', (F 10))
  $script:hintBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $script:hintBg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(225, 20, 21, 29))

  $overlay.Add_Paint({
      param($sender, $e)
      try {
        $g = $e.Graphics
        $src = $script:overlayBmp
        $cw = $sender.ClientSize.Width
        $ch = $sender.ClientSize.Height
        if ($src) {
          $g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $cw, $ch), (New-Object System.Drawing.Rectangle 0, 0, $src.Width, $src.Height), [System.Drawing.GraphicsUnit]::Pixel)
        }
        if ($script:selStart -and $script:selEnd) {
          $x1 = [Math]::Min($script:selStart.X, $script:selEnd.X)
          $y1 = [Math]::Min($script:selStart.Y, $script:selEnd.Y)
          $w1 = [Math]::Abs($script:selStart.X - $script:selEnd.X)
          $h1 = [Math]::Abs($script:selStart.Y - $script:selEnd.Y)
          $g.FillRectangle($script:dimBrush, 0, 0, $cw, $y1)
          $g.FillRectangle($script:dimBrush, 0, $y1 + $h1, $cw, [Math]::Max(0, $ch - $y1 - $h1))
          $g.FillRectangle($script:dimBrush, 0, $y1, $x1, $h1)
          $g.FillRectangle($script:dimBrush, $x1 + $w1, $y1, [Math]::Max(0, $cw - $x1 - $w1), $h1)
          $g.DrawRectangle($script:selPen, $x1, $y1, $w1, $h1)
        } else {
          $g.FillRectangle($script:dimBrush, 0, 0, $cw, $ch)
        }
        $label = [string]$script:ui.overlayHint
        if ($script:hotkeyLabel) { $label = $label + ' | ' + $script:hotkeyLabel }
        $size = $g.MeasureString($label, $script:hintFont)
        $bx = S 14
        $by = S 12
        $g.FillRectangle($script:hintBg, $bx, $by, ($size.Width + (S 22)), ($size.Height + (S 8)))
        $g.DrawString($label, $script:hintFont, $script:hintBrush, ($bx + (S 11)), ($by + (S 5)))
      } catch { }
    })

  $overlay.Add_MouseDown({
      param($sender, $e)
      try {
        if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Right) { $script:selDone = $false; $sender.Close(); return }
        $script:selStart = $e.Location
        $script:selEnd = $e.Location
        $sender.Invalidate()
      } catch { }
    })
  $overlay.Add_MouseMove({
      param($sender, $e)
      try {
        if ($script:selStart) {
          $prev = $script:selEnd
          $script:selEnd = $e.Location
          if ($prev) {
            $dirty = [System.Drawing.Rectangle]::Union((Get-SelBox $script:selStart $prev), (Get-SelBox $script:selStart $e.Location))
            $dirty.Inflate((S 8), (S 8))
            $sender.Invalidate($dirty)
          } else {
            $sender.Invalidate()
          }
        }
      } catch { }
    })
  $overlay.Add_MouseUp({
      param($sender, $e)
      try {
        if (-not $script:selStart) { return }
        $script:selEnd = $e.Location
        $script:selDone = $true
        $sender.Close()
      } catch { }
    })
  $overlay.Add_KeyDown({
      param($sender, $e)
      try {
        if ($e.KeyCode -eq [System.Windows.Forms.Keys]::Escape) {
          $script:selDone = $false
          $e.SuppressKeyPress = $true
          $sender.Close()
        }
      } catch { }
    })
  $overlay.Add_Shown({
      try {
        $f = $script:ovForm
        $f.Activate()
        [void][DbNative]::SetForegroundWindow($f.Handle)
        $f.Focus()
      } catch { }
    })

  Log-Line ('select-region start vs=' + $vs.Left + ',' + $vs.Top + ' ' + $vs.Width + 'x' + $vs.Height)
  [void]$overlay.ShowDialog()
  Log-Line 'select-region closed'
  $done = $script:selDone
  $start = $script:selStart
  $end = $script:selEnd
  try { $overlay.Dispose() } catch { }
  $script:ovForm = $null

  try {
    $script:selPen.Dispose()
    $script:dimBrush.Dispose()
    $script:hintFont.Dispose()
    $script:hintBrush.Dispose()
    $script:hintBg.Dispose()
  } catch { }

  if (-not $done -or -not $start -or -not $end) {
    try { $bmp.Dispose() } catch { }
    $script:overlayBmp = $null
    return $null
  }
  $box = Get-SelBox $start $end
  if ($box.Width -lt (S 8) -or $box.Height -lt (S 8)) {
    try { $bmp.Dispose() } catch { }
    $script:overlayBmp = $null
    return $null
  }
  return @{ x = ($vs.Left + $box.X); y = ($vs.Top + $box.Y); width = $box.Width; height = $box.Height; vs = $vs; bitmap = $bmp }
}

function Capture-Region($sel, $dir, $index, [long]$hwnd) {
  # One capture only: crop the frozen bitmap that Select-Region already grabbed.
  $bmp = $sel.bitmap
  $vs = $sel.vs
  $local = New-Object System.Drawing.Rectangle ([int]($sel.x - $vs.Left)), ([int]($sel.y - $vs.Top)), ([int]$sel.width), ([int]$sel.height)
  $shot = Save-Shot $bmp $local $dir ("shot-$index.png")
  $screen = Save-Screen $bmp $dir ("screen-$index.png")
  return [pscustomobject]@{
    shot   = $shot
    screen = $screen
    rect   = @{ x = $sel.x; y = $sel.y; width = $sel.width; height = $sel.height }
    window = (Get-TargetWindowInfo $hwnd)
    note   = ''
  }
}

# ------------------------------------------------------------------ task box

function Show-TaskInput($shots, $initialText, $rectScreenX, $rectScreenY, $rectW, $rectH, $vs) {
  $w = S($PanelWidth)
  $padL = S(14)
  $titleW = S(300)
  $maxTitleW = $w - (S 240)
  if ($titleW -gt $maxTitleW) { $titleW = $maxTitleW }
  if ($titleW -lt (S 120)) { $titleW = S(120) }
  $yTitle = S(8)
  $hTitle = S(20)
  $hBox = S(42)
  $yBox = $yTitle + $hTitle + (S 6)
  $hNote = S(34)
  $yNote = $yBox + $hBox + (S 8)
  $hHint = S(18)
  $yHint = $yNote + $hNote + (S 2)
  $h = $yHint + $hHint + (S 10)

  $pos = $null
  $saved = Read-PanelPos
  if ($saved) { $pos = Clamp-PanelPos $saved $w $h $vs }
  if (-not $pos) { $pos = Place-Panel $w $h $rectScreenX $rectScreenY $rectW $rectH $vs }

  $form = New-Panel $pos.x $pos.y $w $h
  try { $form.Opacity = [Math]::Max(0.55, [Math]::Min(1.0, $PanelOpacity)) } catch { }
  $script:dragForm = $form
  $script:dragging = $false

  $shotWord = [string]$script:ui.shots
  if ($shots.Count -eq 1 -and $script:shotWordOne.ContainsKey($script:uiLang)) { $shotWord = [string]$script:shotWordOne[$script:uiLang] }
  $countLabel = "$($shots.Count) $shotWord | $([int]$rectW)x$([int]$rectH)"
  $title = New-Object System.Windows.Forms.Label
  $title.Text = "$($script:ui.panelTitle) | $countLabel"
  $title.ForeColor = [System.Drawing.Color]::FromArgb(150, 156, 175)
  $title.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 9))
  $title.UseMnemonic = $false
  $title.AutoEllipsis = $true
  $title.Bounds = New-Object System.Drawing.Rectangle $padL, $yTitle, $titleW, $hTitle
  $form.Controls.Add($title)
  Add-DragTo $title $true

  $chipX = $padL + $titleW + (S 8)
  $chip = New-Object System.Windows.Forms.Label
  $chip.Text = Get-TargetChipText
  $chip.ForeColor = $script:accentColor
  $chip.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 9))
  $chip.AutoSize = $false
  $chip.UseMnemonic = $false
  $chip.AutoEllipsis = $true
  $chip.TextAlign = 'MiddleRight'
  $chip.Cursor = [System.Windows.Forms.Cursors]::Hand
  $chip.Bounds = New-Object System.Drawing.Rectangle $chipX, $yTitle, ($w - $chipX - $padL), $hTitle
  $form.Controls.Add($chip)
  Add-DragTo $chip $true
  $script:panelChip = $chip

  $boxX = S(12)
  $boxW = $w - (S 24)
  $box = New-Object DbTaskBox
  $box.BorderStyle = 'None'
  $box.Multiline = $false
  $box.AcceptsReturn = $false
  $box.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 12))
  $box.BackColor = [System.Drawing.Color]::FromArgb(27, 29, 39)
  $box.ForeColor = [System.Drawing.Color]::White
  $box.Bounds = New-Object System.Drawing.Rectangle $boxX, $yBox, $boxW, $hBox
  $box.Text = [string]$initialText
  $box.CycleVk = [int]$script:keys.cycle.vk
  $box.CycleMods = [int]$script:keys.cycle.mods
  $box.CycleBackVk = [int]$script:keys.cycleBack.vk
  $box.CycleBackMods = [int]$script:keys.cycleBack.mods
  $form.Controls.Add($box)
  $script:panelBox = $box

  if (-not $box.Text) {
    try {
      $rc = [DbNative]::SendMessage($box.Handle, 0x1501, [IntPtr]1, [string]$script:ui.placeholder)
      if ($rc -eq [IntPtr]::Zero) { Log-Line 'EM_SETCUEBANNER returned 0 (placeholder will not render)' }
    } catch {
      Log-Line ('EM_SETCUEBANNER failed: ' + $_.Exception.Message)
    }
  }

  $noteLabel = New-Object System.Windows.Forms.Label
  $noteLabel.ForeColor = [System.Drawing.Color]::FromArgb(120, 128, 148)
  $noteLabel.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 8.5))
  $noteLabel.UseMnemonic = $false
  $noteLabel.Bounds = New-Object System.Drawing.Rectangle $padL, $yNote, ($w - (S 28)), $hNote
  $lines = @()
  for ($i = 0; $i -lt $shots.Count; $i++) {
    if ($shots[$i].note) { $lines += ("[{0}] {1}{2}" -f ($i + 1), $script:ui.noteTag, $shots[$i].note) }
  }
  $noteLabel.Text = ($lines -join "   ")
  $form.Controls.Add($noteLabel)
  Add-DragTo $noteLabel $true

  $hintDefault = ([string]$script:ui.enterHint) -f `
      (Get-KeyLabel $script:keys.dispatch), (Get-KeyLabel $script:keys.shot), (Get-KeyLabel $script:keys.note), `
      (Get-KeyLabel $script:keys.cycle), (Get-KeyLabel $script:keys.cancel)
  $hint = New-Object System.Windows.Forms.Label
  $hint.Text = $hintDefault
  $hint.ForeColor = [System.Drawing.Color]::FromArgb(110, 118, 138)
  $hint.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 8.5))
  $hint.UseMnemonic = $false
  $hint.Bounds = New-Object System.Drawing.Rectangle $padL, $yHint, ($w - (S 28)), $hHint
  $form.Controls.Add($hint)
  Add-DragTo $hint $true
  $script:panelHint = $hint
  $script:panelHintDefault = $hintDefault

  Add-DragTo $form $true

  $script:panelAction = 'cancel'
  $script:panelText = [string]$initialText
  $script:histIndex = -1
  $script:histDraft = ''

  $onKey = {
    param($sender, $ea)
    try {
      if (Test-KeyCombo $ea $script:keys.cycle) {
        Invoke-Cycle 1
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        return
      }
      if (Test-KeyCombo $ea $script:keys.cycleBack) {
        Invoke-Cycle -1
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        return
      }
      if (Test-KeyCombo $ea $script:keys.dispatch) {
        $text = [string]$script:panelBox.Text
        if (-not $text.Trim()) {
          $script:panelHint.ForeColor = $script:accentColor
          $script:panelHint.Text = [string]$script:ui.emptyHint
          Log-Line 'empty input, dispatch blocked'
          $ea.SuppressKeyPress = $true
          $ea.Handled = $true
          return
        }
        $script:panelText = $text
        $script:panelAction = 'dispatch'
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        Log-Line 'panel action=dispatch'
        $script:dragForm.Close()
        return
      }
      if (Test-KeyCombo $ea $script:keys.shot) {
        $script:panelText = [string]$script:panelBox.Text
        $script:panelAction = 'next'
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        Log-Line 'panel action=next'
        $script:dragForm.Close()
        return
      }
      if (Test-KeyCombo $ea $script:keys.note) {
        $script:panelText = [string]$script:panelBox.Text
        $script:panelAction = 'note'
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        Log-Line 'panel action=note'
        $script:dragForm.Close()
        return
      }
      if (Test-KeyCombo $ea $script:keys.cancel) {
        $script:panelAction = 'cancel'
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        Log-Line 'panel action=cancel'
        $script:dragForm.Close()
        return
      }
      if (Test-KeyCombo $ea $script:keys.histUp) {
        Invoke-History 1
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        return
      }
      if (Test-KeyCombo $ea $script:keys.histDown) {
        Invoke-History -1
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        return
      }
    } catch {
      Log-Line ('panel key error: ' + $_.Exception.Message)
    }
  }

  $form.Add_KeyDown($onKey)
  $box.Add_CycleRequest({ Invoke-Cycle 1 })
  $box.Add_CycleBackRequest({ Invoke-Cycle -1 })
  $box.Add_TextChanged({
      param($sender, $ea)
      try {
        if ($script:panelHint -and $script:panelHint.Text -ne $script:panelHintDefault) {
          if ($script:panelBox.Text.Trim()) {
            $script:panelHint.ForeColor = [System.Drawing.Color]::FromArgb(110, 118, 138)
            $script:panelHint.Text = $script:panelHintDefault
          }
        }
      } catch { }
    })
  $chip.Add_Click({
      param($sender, $ea)
      try { Invoke-Cycle 1; $script:panelBox.Focus() } catch { }
    })
  $form.Add_Shown({
      try {
        $f = $script:dragForm
        $f.Activate()
        [void][DbNative]::SetForegroundWindow($f.Handle)
        $script:panelBox.Focus()
        $script:panelBox.SelectionStart = $script:panelBox.Text.Length
      } catch { }
    })

  [void]$form.ShowDialog()
  Log-Line ('panel-close action=' + $script:panelAction + ' target=' + $script:targetIndex)
  $result = @{ action = $script:panelAction; text = $script:panelText; targetIndex = $script:targetIndex }
  $script:panelBox = $null
  $script:panelChip = $null
  $script:panelHint = $null
  $script:dragForm = $null
  try { $form.Dispose() } catch { }
  return $result
}

function Show-NoteInput($current, $rectScreenX, $rectScreenY, $rectW, $rectH, $vs) {
  $w = S($PanelWidth)
  $h = S(110)
  $pos = Place-Panel $w $h $rectScreenX ($rectScreenY + (S 40)) $rectW $rectH $vs
  $form = New-Panel $pos.x $pos.y $w $h
  try { $form.Opacity = [Math]::Max(0.55, [Math]::Min(1.0, $PanelOpacity)) } catch { }
  $script:dragForm = $form
  $script:dragging = $false

  $title = New-Object System.Windows.Forms.Label
  $title.Text = $script:ui.noteTitle
  $title.ForeColor = [System.Drawing.Color]::FromArgb(150, 156, 175)
  $title.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 9))
  $title.UseMnemonic = $false
  $title.Bounds = New-Object System.Drawing.Rectangle (S 14), (S 8), ($w - (S 28)), (S 20)
  $form.Controls.Add($title)
  Add-DragTo $title $false

  $box = New-Object System.Windows.Forms.TextBox
  $box.BorderStyle = 'None'
  $box.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 11))
  $box.BackColor = [System.Drawing.Color]::FromArgb(27, 29, 39)
  $box.ForeColor = [System.Drawing.Color]::White
  $box.Bounds = New-Object System.Drawing.Rectangle (S 12), (S 32), ($w - (S 24)), (S 36)
  $box.Text = [string]$current
  $form.Controls.Add($box)
  $script:panelBox = $box
  $script:panelChip = $null
  $script:panelHint = $null

  $hint = New-Object System.Windows.Forms.Label
  $hint.Text = ([string]$script:ui.noteHint) -f (Get-KeyLabel $script:keys.dispatch), (Get-KeyLabel $script:keys.cancel)
  $hint.ForeColor = [System.Drawing.Color]::FromArgb(110, 118, 138)
  $hint.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 8.5))
  $hint.UseMnemonic = $false
  $hint.Bounds = New-Object System.Drawing.Rectangle (S 14), (S 78), ($w - (S 28)), (S 18)
  $form.Controls.Add($hint)
  Add-DragTo $hint $false
  Add-DragTo $form $false

  $script:noteValue = $null
  $onKey = {
    param($sender, $ea)
    try {
      if (Test-KeyCombo $ea $script:keys.dispatch) {
        $script:noteValue = [string]$script:panelBox.Text
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        $script:dragForm.Close()
        return
      }
      if (Test-KeyCombo $ea $script:keys.cancel) {
        $script:noteValue = $null
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        $script:dragForm.Close()
        return
      }
    } catch { }
  }
  $form.Add_KeyDown($onKey)
  $form.Add_Shown({
      try {
        $f = $script:dragForm
        $f.Activate()
        [void][DbNative]::SetForegroundWindow($f.Handle)
        $script:panelBox.Focus()
        $script:panelBox.SelectionStart = $script:panelBox.Text.Length
      } catch { }
    })

  [void]$form.ShowDialog()
  $value = $script:noteValue
  $script:panelBox = $null
  $script:dragForm = $null
  try { $form.Dispose() } catch { }
  return $value
}

function Show-PathInput($defaultPath, $rectScreenX, $rectScreenY, $rectW, $rectH, $vs) {
  $w = S($PanelWidth)
  $h = S(112)
  $pos = Place-Panel $w $h $rectScreenX $rectScreenY $rectW $rectH $vs
  $form = New-Panel $pos.x $pos.y $w $h
  try { $form.Opacity = [Math]::Max(0.55, [Math]::Min(1.0, $PanelOpacity)) } catch { }
  $script:dragForm = $form
  $script:dragging = $false

  $title = New-Object System.Windows.Forms.Label
  $title.Text = $script:ui.pathTitle
  $title.ForeColor = [System.Drawing.Color]::FromArgb(150, 156, 175)
  $title.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 9))
  $title.UseMnemonic = $false
  $title.Bounds = New-Object System.Drawing.Rectangle (S 14), (S 8), ($w - (S 28)), (S 20)
  $form.Controls.Add($title)
  Add-DragTo $title $false

  $box = New-Object System.Windows.Forms.TextBox
  $box.BorderStyle = 'None'
  $box.Font = New-Object System.Drawing.Font('Consolas', (F 10.5))
  $box.BackColor = [System.Drawing.Color]::FromArgb(27, 29, 39)
  $box.ForeColor = [System.Drawing.Color]::White
  $box.Bounds = New-Object System.Drawing.Rectangle (S 12), (S 32), ($w - (S 24)), (S 34)
  $box.Text = [string]$defaultPath
  $form.Controls.Add($box)
  $script:panelBox = $box
  $script:panelChip = $null
  $script:panelHint = $null

  $hint = New-Object System.Windows.Forms.Label
  $hint.Text = ([string]$script:ui.pathHint) -f (Get-KeyLabel $script:keys.dispatch), (Get-KeyLabel $script:keys.cancel)
  $hint.ForeColor = [System.Drawing.Color]::FromArgb(110, 118, 138)
  $hint.Font = New-Object System.Drawing.Font('Microsoft YaHei', (F 8.5))
  $hint.UseMnemonic = $false
  $hint.Bounds = New-Object System.Drawing.Rectangle (S 14), (S 78), ($w - (S 28)), (S 18)
  $form.Controls.Add($hint)
  Add-DragTo $hint $false
  Add-DragTo $form $false

  $script:pathValue = $defaultPath
  $onKey = {
    param($sender, $ea)
    try {
      if (Test-KeyCombo $ea $script:keys.dispatch) {
        $script:pathValue = [string]$script:panelBox.Text
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        $script:dragForm.Close()
        return
      }
      if (Test-KeyCombo $ea $script:keys.cancel) {
        $script:pathValue = $null
        $ea.SuppressKeyPress = $true
        $ea.Handled = $true
        $script:dragForm.Close()
        return
      }
    } catch { }
  }
  $form.Add_KeyDown($onKey)
  $form.Add_Shown({
      try {
        $f = $script:dragForm
        $f.Activate()
        [void][DbNative]::SetForegroundWindow($f.Handle)
        $script:panelBox.Focus()
        $script:panelBox.SelectionStart = $script:panelBox.Text.Length
      } catch { }
    })

  [void]$form.ShowDialog()
  $value = $script:pathValue
  $script:panelBox = $null
  $script:dragForm = $null
  try { $form.Dispose() } catch { }
  return $value
}

# --------------------------------------------------------------- hotkey setup

function Clear-Hotkeys {
  if ($null -eq $script:hotkeyForm) { return }
  for ($i = 1; $i -le 3; $i++) {
    try { [void][DbNative]::UnregisterHotKey($script:hotkeyForm.Handle, $i) } catch { }
  }
}

function Register-HotkeySet($list, [int]$maxCount) {
  $names = New-Object System.Collections.ArrayList
  $seen = @{}
  foreach ($c in @($list)) {
    if ($null -eq $c) { continue }
    if ($names.Count -ge $maxCount) { break }
    if (-not (Test-HotkeyAllowed $c)) { continue }
    $key = "{0}:{1}" -f $c.mods, $c.vk
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true
    $id = $names.Count + 1
    $okReg = $false
    try { $okReg = [DbNative]::RegisterHotKey($script:hotkeyForm.Handle, $id, [uint32]$c.mods, [uint32]$c.vk) } catch { $okReg = $false }
    if ($okReg) { [void]$names.Add([string]$c.name) }
  }
  return @($names)
}

function Try-Register-All([bool]$allowFallback) {
  Clear-Hotkeys
  $names = @(Register-HotkeySet $script:requested 3)
  if ($names.Count -eq 0 -and $allowFallback) {
    $names = @(Register-HotkeySet $script:fallbacks 1)
  }
  return @($names)
}

function Cleanup-Helper {
  try { Clear-Hotkeys } catch { }
  try {
    if ($script:mutex -and $script:mutexOwned) {
      $script:mutex.ReleaseMutex()
      $script:mutexOwned = $false
    }
  } catch { }
  try {
    if ($script:retryTimer) { $script:retryTimer.Stop() }
    if ($script:triggerTimer) { $script:triggerTimer.Stop() }
    if ($script:parentTimer) { $script:parentTimer.Stop() }
  } catch { }
}

# ---------------------------------------------------------------- bounty flow

function Invoke-Bounty {
  if ($script:busy) {
    Log-Line 'busy, trigger ignored'
    return
  }
  $script:busy = $true
  $targetHwnd = 0
  try {
    $targetHwnd = [long][DbNative]::GetForegroundWindow()

    $keepId = ''
    if ($script:targetIndex -ge 0 -and $script:targetIndex -lt $script:targets.Count) { $keepId = $script:targets[$script:targetIndex].id }
    Load-Targets
    if ($keepId) {
      for ($i = 0; $i -lt $script:targets.Count; $i++) {
        if ($script:targets[$i].id -eq $keepId) { $script:targetIndex = $i; break }
      }
    }

    $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss-fff')
    $dir = Join-Path $OutDir $stamp
    Ensure-Dir $dir

    $shots = New-Object System.Collections.ArrayList
    $task = ''
    $cancelled = $false
    $lastSel = $null
    $panel = $null

    while ($true) {
      $sel = Select-Region
      if ($null -eq $sel) { $cancelled = $true; break }
      $lastSel = $sel
      $shot = $null
      try {
        $shot = Capture-Region $sel $dir ($shots.Count + 1) $targetHwnd
      } finally {
        try { if ($sel.bitmap) { $sel.bitmap.Dispose() } } catch { }
        $script:overlayBmp = $null
      }
      [void]$shots.Add($shot)

      $panel = $null
      while ($true) {
        $panel = Show-TaskInput $shots $task $sel.x $sel.y $sel.width $sel.height $sel.vs
        $task = [string]$panel.text
        if ($panel.action -eq 'next') { Save-History $task; break }
        if ($panel.action -eq 'note') {
          $note = Show-NoteInput ([string]$shots[$shots.Count - 1].note) $sel.x $sel.y $sel.width $sel.height $sel.vs
          if ($null -ne $note) { $shots[$shots.Count - 1].note = [string]$note }
          continue
        }
        if ($panel.action -eq 'dispatch') { Save-History $task; break }
        $cancelled = $true
        break
      }
      if ($cancelled) { break }
      if ($panel -and $panel.action -eq 'next') { continue }
      break
    }

    if ($cancelled -or $shots.Count -eq 0) {
      Emit ([ordered]@{ ok = $true; type = 'cancelled' })
      if ($targetHwnd -ne 0) { try { [void][DbNative]::SetForegroundWindow([IntPtr]$targetHwnd) } catch { } }
      return
    }

    $cwd = ''
    if ($AskPath -and ($script:targetIndex -lt 0) -and $lastSel) {
      $chosen = Show-PathInput $DefaultCwd $lastSel.x $lastSel.y $lastSel.width $lastSel.height $lastSel.vs
      if ($null -eq $chosen) { $chosen = $DefaultCwd }
      $cwd = [string]$chosen
    }

    $first = $shots[0]
    $targetSessionId = ''
    $targetTitle = ''
    if ($script:targetIndex -ge 0 -and $script:targetIndex -lt $script:targets.Count) {
      $targetSessionId = $script:targets[$script:targetIndex].id
      $targetTitle = $script:targets[$script:targetIndex].title
    }

    $shotList = @()
    foreach ($s in $shots) {
      $shotList += [ordered]@{
        shot   = $s.shot
        screen = $s.screen
        rect   = $s.rect
        note   = [string]$s.note
      }
    }

    Emit ([ordered]@{
        ok              = $true
        type            = 'bounty'
        lang            = $script:uiLang
        task            = $task
        shots           = $shotList
        cwd             = $cwd
        shot            = $first.shot
        screen          = $first.screen
        rect            = $first.rect
        targetSessionId = $targetSessionId
        targetTitle     = $targetTitle
        window          = (Get-TargetWindowInfo $targetHwnd)
        dir             = $dir
      })
  } catch {
    Emit ([ordered]@{ ok = $false; type = 'error'; error = $_.Exception.Message })
  } finally {
    $script:busy = $false
  }
}

# =================================================================== bootstrap

$script:busy = $false
$script:mutex = $null
$script:mutexOwned = $false
$script:hotkeyForm = $null
$script:retryTimer = $null
$script:triggerTimer = $null
$script:parentTimer = $null
$script:registered = @()
$script:hotkeyLabel = ''
$script:panelBox = $null
$script:panelChip = $null
$script:panelHint = $null
$script:panelHintDefault = ''
$script:overlayBmp = $null
$script:dragForm = $null
$script:dragging = $false
$script:dragOffset = @{ x = 0; y = 0 }
$script:dragPersist = $false
$script:historyList = @()
$script:histIndex = -1
$script:histDraft = ''

$script:dpi = Get-DpiScale

$script:keys = @{
  dispatch   = Get-KeyOrDefault $KeyDispatch 'Enter'
  shot       = Get-KeyOrDefault $KeyShot 'Ctrl+T'
  note       = Get-KeyOrDefault $KeyNote 'Ctrl+A'
  cycle      = Get-KeyOrDefault $KeyCycle 'Tab'
  cycleBack  = Get-KeyOrDefault $KeyCycleBack 'Shift+Tab'
  cancel     = Get-KeyOrDefault $KeyCancel 'Esc'
  histUp     = Parse-KeyCombo 'Up'
  histDown   = Parse-KeyCombo 'Down'
}

# ---- probe: register one chord, drop it, report, leave (never touches the mutex)
if ($ProbeHotkey) {
  $probeForm = $null
  $probeOk = $false
  $probeErr = ''
  try {
    $probeForm = New-Object DbHotkeyForm
    [void]$probeForm.Handle
    $p = Parse-Hotkey $ProbeHotkey
    if ($null -eq $p) {
      $probeErr = 'unparsable hotkey'
    } elseif (-not (Test-HotkeyAllowed $p)) {
      $probeErr = 'hotkey needs at least one modifier (Ctrl/Alt/Shift/Win)'
    } else {
      try {
        $probeOk = [DbNative]::RegisterHotKey($probeForm.Handle, 99, [uint32]$p.mods, [uint32]$p.vk)
      } catch {
        $probeOk = $false
        $probeErr = $_.Exception.Message
      }
      if ($probeOk) {
        try { [void][DbNative]::UnregisterHotKey($probeForm.Handle, 99) } catch { }
      } elseif (-not $probeErr) {
        $probeErr = 'RegisterHotKey failed (chord already taken by another app)'
      }
    }
  } catch {
    $probeErr = $_.Exception.Message
  } finally {
    try { if ($probeForm) { $probeForm.Dispose() } } catch { }
  }
  Emit ([ordered]@{ ok = $probeOk; type = 'probe'; hotkey = [string]$ProbeHotkey; error = [string]$probeErr })
  exit 0
}

# ---- single instance guard
$acquired = $true
if (-not $NoMutex) {
  try {
    $script:mutex = New-Object System.Threading.Mutex($false, 'Local\DigitalBountyHelper')
    $acquired = $script:mutex.WaitOne(0)
    $script:mutexOwned = $acquired
  } catch {
    $acquired = $true
  }
}
if (-not $acquired) {
  Emit ([ordered]@{ ok = $true; type = 'duplicate'; hotkey = '' })
  exit 0
}

# ---- output dir (emit an error before falling back to %TEMP%)
function Test-DirWritable([string]$p) {
  try {
    Ensure-Dir $p
    $probe = Join-Path $p ('.write-test-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    [System.IO.File]::WriteAllText($probe, 'ok')
    [System.IO.File]::Delete($probe)
    return $true
  } catch {
    return $false
  }
}

if (-not $OutDir) { $OutDir = Join-Path $env:TEMP 'frame-and-send' }
if (-not (Test-DirWritable $OutDir)) {
  $bad = $OutDir
  Emit ([ordered]@{ ok = $false; type = 'error'; error = ('outDir not writable: ' + $bad) })
  $OutDir = Join-Path $env:TEMP ('frame-and-send-' + [Guid]::NewGuid().ToString('N'))
  Ensure-Dir $OutDir
}
Log-Line ('start pid=' + $PID + ' dpi-aware=' + $script:procDpiOk + ' dpi=' + $script:dpi + ' lang=' + $script:uiLang + ' rawLang=[' + $Lang + '] out=' + $OutDir)

# ---- selftest: capture one fixed rect, no UI, no hotkey
if ($Selftest) {
  try {
    $parts = $SelftestRect -split ','
    $r = New-Object System.Drawing.Rectangle ([int]$parts[0]), ([int]$parts[1]), ([int]$parts[2]), ([int]$parts[3])
    $snap = Get-VirtualBitmap
    $localRect = New-Object System.Drawing.Rectangle ([int]($r.X - $snap.vs.Left)), ([int]($r.Y - $snap.vs.Top)), ([int]$r.Width), ([int]$r.Height)
    $shot = Save-Shot $snap.bitmap $localRect $OutDir 'shot.png'
    $screen = Save-Screen $snap.bitmap $OutDir 'screen.png'
    $snap.bitmap.Dispose()
    $hwnd = [long][DbNative]::GetForegroundWindow()
    Emit ([ordered]@{
        ok       = $true
        type     = 'bounty'
        selftest = $true
        task     = 'selftest'
        lang     = $script:uiLang
        shots    = @([ordered]@{ shot = $shot; screen = $screen; rect = @{ x = $r.X; y = $r.Y; width = $r.Width; height = $r.Height }; note = '' })
        shot     = $shot
        screen   = $screen
        rect     = @{ x = $r.X; y = $r.Y; width = $r.Width; height = $r.Height }
        window   = (Get-TargetWindowInfo $hwnd)
        dir      = $OutDir
      })
  } catch {
    Emit ([ordered]@{ ok = $false; type = 'error'; error = ($_.Exception.Message) })
  }
  exit 0
}

# ---- hotkey candidates
$script:requested = @()
$requestedNames = @()
if ($Hotkeys) { $requestedNames = @($Hotkeys -split '[,;]') }
if ($requestedNames.Count -eq 0 -and $Hotkey) { $requestedNames = @($Hotkey) }
foreach ($name in $requestedNames) {
  $rawName = [string]$name
  $rawName = $rawName.Trim()
  if (-not $rawName) { continue }
  $c = Parse-Hotkey $rawName
  if ($null -eq $c) { Log-Line ('hotkey unparsable: ' + $rawName); continue }
  if (-not (Test-HotkeyAllowed $c)) { Log-Line ('hotkey rejected (no modifier): ' + $name); continue }
  $script:requested += $c
}
$script:fallbacks = @(
  @{ name = 'Alt+Shift+B'; mods = 0x0001 -bor 0x0004; vk = 0x42; ok = $true },
  @{ name = 'Alt+Shift+X'; mods = 0x0001 -bor 0x0004; vk = 0x58; ok = $true },
  @{ name = 'Alt+Shift+D'; mods = 0x0001 -bor 0x0004; vk = 0x44; ok = $true },
  @{ name = 'Ctrl+Alt+B'; mods = 0x0002 -bor 0x0001; vk = 0x42; ok = $true }
)

$script:hotkeyForm = New-Object DbHotkeyForm
[void]$script:hotkeyForm.Handle

$script:registered = @(Try-Register-All $true)
if ($script:registered.Count -gt 0) { $script:hotkeyLabel = [string]$script:registered[0] }

$script:hotkeyForm.add_Pressed({
    try { Invoke-Bounty } catch { Log-Line ('hotkey handler error: ' + $_.Exception.Message) }
  })

Emit ([ordered]@{
    ok       = $true
    type     = 'ready'
    hotkey   = $script:hotkeyLabel
    hotkeys  = @($script:registered)
    outDir   = $OutDir
    pid      = $PID
    dpi      = $script:dpi
    lang     = $script:uiLang
    panel    = [ordered]@{ width = (S $PanelWidth); offsetY = (S $PanelOffsetY); opacity = [Math]::Max(0.55, [Math]::Min(1.0, $PanelOpacity)); memory = ($PanelMemory -gt 0) }
    keymap   = [ordered]@{
      dispatch  = (Get-KeyLabel $script:keys.dispatch)
      shot      = (Get-KeyLabel $script:keys.shot)
      note      = (Get-KeyLabel $script:keys.note)
      cycle     = (Get-KeyLabel $script:keys.cycle)
      cycleBack = (Get-KeyLabel $script:keys.cycleBack)
      cancel    = (Get-KeyLabel $script:keys.cancel)
    }
  })

if ($script:registered.Count -eq 0) {
  Log-Line 'no hotkey registered, retrying every 5s'
  $script:retryTimer = New-Object System.Windows.Forms.Timer
  $script:retryTimer.Interval = 5000
  $script:retryTimer.Add_Tick({
      try {
        if ($script:registered.Count -gt 0) { $script:retryTimer.Stop(); return }
        $names = @(Try-Register-All $true)
        if ($names.Count -gt 0) {
          $script:registered = @($names)
          $script:hotkeyLabel = [string]$names[0]
          $script:retryTimer.Stop()
          Emit ([ordered]@{
              ok      = $true
              type    = 'ready'
              hotkey  = $script:hotkeyLabel
              hotkeys = @($names)
              outDir  = $OutDir
              pid     = $PID
              retry   = $true
            })
          Log-Line ('hotkey recovered: ' + $script:hotkeyLabel)
        } else {
          Log-Line 'hotkey retry: still nothing'
        }
      } catch {
        Log-Line ('hotkey retry error: ' + $_.Exception.Message)
      }
    })
  $script:retryTimer.Start()
}

# ---- input history
$script:historyList = @(Read-History)

# ---- trigger file (host POST /capture writes it)
if ($TriggerFile) {
  $script:triggerTimer = New-Object System.Windows.Forms.Timer
  $script:triggerTimer.Interval = 500
  $script:triggerTimer.Add_Tick({
      try {
        if (-not (Test-Path -LiteralPath $TriggerFile)) { return }
        Remove-Item -LiteralPath $TriggerFile -Force -ErrorAction SilentlyContinue
        if ($script:busy) { Log-Line 'trigger ignored (busy)'; return }
        Log-Line 'trigger file fired'
        Invoke-Bounty
      } catch {
        Log-Line ('trigger error: ' + $_.Exception.Message)
      }
    })
  $script:triggerTimer.Start()
}

# ---- parent watchdog
if ($ParentPid -gt 0) {
  $script:parentTimer = New-Object System.Windows.Forms.Timer
  $script:parentTimer.Interval = 4000
  $script:parentTimer.Add_Tick({
      try {
        $alive = $true
        try {
          $proc = [System.Diagnostics.Process]::GetProcessById($ParentPid)
          if ($proc.HasExited) { $alive = $false }
        } catch {
          $alive = $false
        }
        if (-not $alive) {
          Log-Line 'parent gone, shutting down'
          Cleanup-Helper
          [Environment]::Exit(0)
        }
      } catch { }
    })
  $script:parentTimer.Start()
}

try {
  [System.Windows.Forms.Application]::Run()
} finally {
  Cleanup-Helper
}
