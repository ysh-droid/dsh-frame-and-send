/**
 * 框选直达 · Frame & Send —— 浏览器半区（classic script，无 ESM 语法）。
 *
 * 由 `/plugins/dsh-frame-and-send/client.js` 作为传统脚本下发，交给 Web GUI 的
 * `window.__ModuleLoader__.load` 执行，因此本文件不能出现 `import` / `export`，
 * React 通过 `require('react')` 从模块表拿。
 *
 * 注册的槽位（先 `slots.spec()` 探测，缺哪个就跳过哪个，不抛错）：
 *   • conversation.session.header.actions —— 会话头部「更多」左边的紧凑按钮，点一下直接框选
 *   • settings.section      —— 设置左侧导航「框选直达」（必须带 label，否则空白行）
 *   • shell.overlay         —— 抽屉本体（全屏浮层；Esc 捕获阶段关闭、锁 body 滚动）
 *   • settings.plugins.tab  —— 插件页卡片（旧构建的 settings.plugin.item 已不存在）
 *
 * 事实来源永远是宿主：GET /frame-and-send/settings 读，POST 只发变更字段（dirty 集合），
 * 之后轮询 GET /frame-and-send/state 直到 ready；/capture、/test-hotkey、/panel-reset
 * 只是动作按钮。宿主重启抓屏助手后新的热键才真正生效。
 *
 * 界面文案全部走 `I18N`（zh / zh-TW / en / ja / ko / es / fr / de）+ `t('key', vars)`；
 * 键名（Enter / Ctrl+T / Tab / Esc / F1–F24）不翻译。
 */
if (typeof window !== 'undefined' && window.__ModuleLoader__) {
window.__ModuleLoader__.load({
  id: 'dsh-frame-and-send',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    /* ------------------------------------------------------------ 常量 */

    const API = '/frame-and-send'
    const PLUGIN_ID = 'dsh-frame-and-send'
    const ORDER = 42
    const MAX_HOTKEYS = 3
    const POLL_INTERVAL = 400
    const POLL_TIMEOUT = 6000
    const CSS_ID = 'dsh-frame-and-send/client.css'

    const NAME_FALLBACK = '框选直达'
    const NAME_EN = 'Frame & Send'
    /* ---------------------------------------------------------- 多语言 i18n */

    const I18N_LANGS = ['zh', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de']

    /** 语言选择器里的名字：一律用母语写法，切到哪个语言都不变。 */
    const I18N_LANG_LABELS = {
      zh: '简体中文',
      'zh-TW': '繁體中文',
      en: 'English',
      ja: '日本語',
      ko: '한국어',
      es: 'Español',
      fr: 'Français',
      de: 'Deutsch',
    }

    /** 内部错误前缀：`db:` 开头的 message 是 i18n key，展示时按当前语言翻译。 */
    const ERR_PREFIX = 'db:'

    /**
     * 词典：扁平 key → 文案。`{name}` 是运行时占位，由 formatText 替换。
     * 只放界面文案；键名（Enter / Ctrl+T / Tab / Esc / F1–F24）不翻译。
     */
    const I18N = {
      zh: {
        'brand.name': `框选直达`,
        'card.title': `{name} 设置`,
        'card.subtitle': `框选屏幕任意区域，说一句，直接进当前会话 —— 不用截图再粘终端`,
        'card.sub.loading': `读取中…`,
        'card.sub.failed': `读取失败`,
        'card.sub.targets': `{count} 个会话`,
        'card.closeTitle': `关闭（Esc）`,
        'card.closeAria': `关闭设置`,
        'card.accentDot': `主题色（accent）预览`,
        'state.ready': `抓屏助手就绪`,
        'state.notReady': `抓屏助手未就绪`,
        'state.notRunning': `抓屏助手未运行`,
        'warn.stale': `宿主半区还是旧版（插件升级后没重启）：保存新字段、现在框选、测试热键、重置位置都不会生效。双击 重启DSH.cmd，再刷新本页即可。`,
        'warn.notReady': `抓屏助手未就绪：{error}`,
        'warn.restarts': `抓屏助手重启过 {count} 次{suffix}。热键被别的程序占用时会这样。`,
        'warn.restarts.ready': `（当前已就绪）`,
        'warn.restarts.notReady': `（还没起来）`,
        'warn.host': `宿主提示：{list}`,
        'warn.readFailed': `读取插件状态失败（宿主路由可能还没起来）`,
        'warn.settingsOnly': `设置接口无响应，下面显示的是 /state 里的快照`,
        'warn.staleAction': `宿主半区还是旧版，这个按钮要重启 DSH 后才生效（双击 重启DSH.cmd）`,
        'action.capture': `现在框选`,
        'action.capture.busy': `触发中…`,
        'action.probe': `测试热键`,
        'action.probe.busy': `测试中…`,
        'action.reload': `重载`,
        'action.openSettings': `打开设置`,
        'action.addHotkey': `+ 添加备用热键`,
        'action.delete': `删除`,
        'action.delete.title': `删掉这一行`,
        'action.delete.disabled': `至少要留一个热键`,
        'action.resetPanel': `重置位置`,
        'action.resetKeymap': `恢复默认键位`,
        'action.save': `保存`,
        'action.saveCount': `保存 {count} 项`,
        'action.save.busy': `保存中…`,
        'action.save.title': `保存（只提交改动过的字段）`,
        'action.save.titleBlocked': `session 模式要先选会话`,
        'live.hotkey': `实际热键：`,
        'live.none': `（未注册成功）`,
        'capture.ok': `已触发框选，看屏幕上`,
        'capture.fail': `触发失败：{error}`,
        'probe.ok': `可以注册：{hotkey}`,
        'probe.fail': `注册失败：{error}`,
        'probe.occupied': `被别的程序占用`,
        'err.noResponse': `宿主没有回应`,
        'err.badJson': `响应不是合法 JSON`,
        'section.hotkeys': `热键`,
        'section.panel': `面板`,
        'section.target': `派发目标`,
        'section.keymap': `面板内键位`,
        'section.copy': `文案`,
        'field.hotkey.main': `主热键`,
        'field.hotkey.backup': `备用热键 {index}`,
        'field.hotkey.add': `添加`,
        'hint.hotkey.main': `全局生效；点击输入框后直接按组合键，Esc 退出录制、Backspace 清空`,
        'hint.hotkey.max': `最多 {count} 个`,
        'rec.placeholder': `点击后按组合键`,
        'rec.recording': `按下组合键…`,
        'rec.title': `点击后按下组合键；Esc 退出录制，Backspace 清空`,
        'rec.titleRecording': `按下组合键…`,
        'rec.hint.start': `按下组合键…（Esc 退出，Backspace 清空）`,
        'rec.hint.modifierOnly': `继续按一个主键（字母 / 数字 / F1–F24 / Enter / Tab / 方向键）…`,
        'rec.hint.unknown': `这个键录不进来，换一个试试`,
        'rec.hint.hotkeyMain': `全局热键只支持字母、数字或 F1–F24`,
        'rec.hint.needModifier': `至少加一个修饰键（Ctrl / Alt / Shift / Win）`,
        'rec.hint.cleared': `已清空`,
        'rec.aria': `{label}录制：当前 {value}`,
        'rec.ariaEmpty': `未设置`,
        'rec.label.keymap': `{label}键`,
        'rec.label.fallback': `按键`,
        'field.panelOpacity': `面板透明度`,
        'hint.panelOpacity': `0.55–1，框选后输入条的整体不透明度`,
        'field.panelWidth': `面板宽度`,
        'field.panelOffset': `面板距选区`,
        'field.panelMemory': `记住面板位置`,
        'hint.panelMemory': `拖动过的位置写进 panel-pos.json，下次沿用`,
        'field.panelPos': `面板位置`,
        'field.inputHistory': `输入历史`,
        'hint.inputHistory': `0–20 条，面板里 ↑/↓ 翻历史`,
        'field.accent': `主题色`,
        'field.dim': `遮罩浓度`,
        'check.on': `开启`,
        'check.off': `关闭`,
        'unit.entries': `{count} 条`,
        'unit.px': `{value} px`,
        'unit.percent': `{value}%`,
        'field.targetMode': `目标模式`,
        'hint.targetMode': `默认「新建对话」，不会顺手把你的任务塞进别人的会话`,
        'targetMode.new': `新建对话（默认）`,
        'targetMode.auto': `最新 / 最近活跃会话`,
        'targetMode.queue': `正在进行的会话（排队）`,
        'targetMode.session': `固定某个会话`,
        'field.targetSession': `目标会话`,
        'hint.targetSession': `固定会话必须选一个；没选之前保存会被拦下`,
        'targetSession.none': `（未选择）`,
        'targetSession.offline': `（未打开）`,
        'err.sessionMissing.inline': `session 模式还没选会话：先在「目标会话」里选一个，否则保存会被拦下。`,
        'field.askPath': `工作目录`,
        'hint.askPath': `关掉它，派发时就不会突然弹一个没人告诉你的路径面板`,
        'check.askPath': `派发前询问工作目录（默认关）`,
        'field.context': `附带上下文`,
        'check.ocr': `本地 OCR`,
        'check.windowInfo': `窗口全文`,
        'check.attachImage': `附带截图`,
        'keymap.dispatch': `派发`,
        'keymap.shot': `再截一张`,
        'keymap.note': `加备注`,
        'keymap.cycle': `下一个目标`,
        'keymap.cycleBack': `上一个目标`,
        'keymap.cancel': `取消`,
        'hint.keymap': `默认：{dispatch} 派发 · {shot} 再截一张 · {note} 加备注 · {cycle} 换目标 · {cancel} 取消`,
        'field.language': `界面语言`,
        'field.displayName': `显示名`,
        'hint.displayName': `设置页面、侧栏、抽屉标题都读这个`,
        'field.placeholder': `输入框提示`,
        'hint.placeholder': `留空用语言默认文案`,
        'placeholder.input': `说一句：查这个报错并修复`,
        'field.overlayHint': `框选提示`,
        'hint.overlayHint': `留空用语言默认文案`,
        'placeholder.overlay': `框选要送走的区域 · Esc 取消`,
        'status.pending': `待保存：{count} 项`,
        'status.noChanges': `没有改动`,
        'status.nothingToSend': `没有可提交的改动`,
        'status.saving': `保存中…`,
        'status.sessionMissing': `session 模式还没选会话，先在上面选一个`,
        'status.needHotkey': `至少要留一个全局热键`,
        'status.saveFail': `保存失败：{error}`,
        'status.savedOk': `已保存 · 实际热键 {hotkey}`,
        'status.savedUnknown': `已保存 · 但读不到运行状态（/state 无响应）`,
        'status.savedNoReady': `已保存，但抓屏助手没起来：{error}`,
        'status.helperNoReady': `助手没有报到 ready`,
        'status.saved': `已保存`,
        'status.warnAppend': `{text}；宿主提示：{list}`,
        'status.droppedAppend': `{text}；旧版宿主丢弃了 {keys}，重启 DSH 后生效`,
        'status.writeFailed': `写盘失败：settings.json 不可写，本次修改只在内存生效`,
        'sep.list': `、`,
        'sep.semicolon': `；`,
        'footer.empty': `还没有框选记录`,
        'footer.last': `上次 {time}`,
        'footer.lastUnknown': `上次 时间未知`,
        'footer.failed': `派发失败：{error}`,
        'footer.delivered': `已送达 {title}`,
        'footer.deliveredNoTitle': `已送达（会话标题未取到）`,
        'footer.chars': `{count} 字符`,
        'footer.shots': `{count} 张截图`,
        'header.title': `{name}：点一下框选{suffix}，右键打开设置`,
        'header.hotkeySuffix': `（热键 {hotkey}）`,
        'header.aria': `{name}：框选屏幕并发送到当前会话`,
        'reset.ok': `面板位置已重置`,
        'reset.fail': `重置失败：{error}`,
      },
      'zh-TW': {
        'brand.name': `框選直達`,
        'card.title': `{name} 設定`,
        'card.subtitle': `框選螢幕任意區域，說一句，直接進目前對話 —— 不用截圖再貼終端`,
        'card.sub.loading': `讀取中…`,
        'card.sub.failed': `讀取失敗`,
        'card.sub.targets': `{count} 個對話`,
        'card.closeTitle': `關閉（Esc）`,
        'card.closeAria': `關閉設定`,
        'card.accentDot': `主題色（accent）預覽`,
        'state.ready': `擷取助手就緒`,
        'state.notReady': `擷取助手未就緒`,
        'state.notRunning': `擷取助手未執行`,
        'warn.stale': `宿主半區還是舊版（外掛更新後沒重新啟動）：儲存新欄位、現在框選、測試熱鍵、重設位置都不會生效。雙擊 重启DSH.cmd，再重新整理本頁即可。`,
        'warn.notReady': `擷取助手未就緒：{error}`,
        'warn.restarts': `擷取助手重啟過 {count} 次{suffix}。熱鍵被別的程式占用時會這樣。`,
        'warn.restarts.ready': `（目前就緒）`,
        'warn.restarts.notReady': `（還沒起來）`,
        'warn.host': `宿主提示：{list}`,
        'warn.readFailed': `讀取外掛狀態失敗（宿主路由可能還沒起來）`,
        'warn.settingsOnly': `設定介面沒有回應，下面顯示的是 /state 裡的快照`,
        'warn.staleAction': `宿主半區還是舊版，這個按鈕要重新啟動 DSH 後才生效（雙擊 重启DSH.cmd）`,
        'action.capture': `現在框選`,
        'action.capture.busy': `觸發中…`,
        'action.probe': `測試熱鍵`,
        'action.probe.busy': `測試中…`,
        'action.reload': `重新載入`,
        'action.openSettings': `開啟設定`,
        'action.addHotkey': `+ 新增備用熱鍵`,
        'action.delete': `刪除`,
        'action.delete.title': `刪掉這一列`,
        'action.delete.disabled': `至少要留一個熱鍵`,
        'action.resetPanel': `重設位置`,
        'action.resetKeymap': `還原預設鍵位`,
        'action.save': `儲存`,
        'action.saveCount': `儲存 {count} 項`,
        'action.save.busy': `儲存中…`,
        'action.save.title': `儲存（只送出改過的欄位）`,
        'action.save.titleBlocked': `session 模式要先選對話`,
        'live.hotkey': `實際熱鍵：`,
        'live.none': `（未註冊成功）`,
        'capture.ok': `已觸發框選，看螢幕上`,
        'capture.fail': `觸發失敗：{error}`,
        'probe.ok': `可以註冊：{hotkey}`,
        'probe.fail': `註冊失敗：{error}`,
        'probe.occupied': `被別的程式占用`,
        'err.noResponse': `宿主沒有回應`,
        'err.badJson': `回應不是合法 JSON`,
        'section.hotkeys': `熱鍵`,
        'section.panel': `面板`,
        'section.target': `派送目標`,
        'section.keymap': `面板內鍵位`,
        'section.copy': `文案`,
        'field.hotkey.main': `主熱鍵`,
        'field.hotkey.backup': `備用熱鍵 {index}`,
        'field.hotkey.add': `新增`,
        'hint.hotkey.main': `全域生效；點一下輸入框後直接按組合鍵，Esc 結束錄製、Backspace 清空`,
        'hint.hotkey.max': `最多 {count} 個`,
        'rec.placeholder': `點一下後按組合鍵`,
        'rec.recording': `按下組合鍵…`,
        'rec.title': `點一下後按下組合鍵；Esc 結束錄製，Backspace 清空`,
        'rec.titleRecording': `按下組合鍵…`,
        'rec.hint.start': `按下組合鍵…（Esc 結束，Backspace 清空）`,
        'rec.hint.modifierOnly': `繼續按一個主鍵（字母 / 數字 / F1–F24 / Enter / Tab / 方向鍵）…`,
        'rec.hint.unknown': `這個鍵錄不進來，換一個試試`,
        'rec.hint.hotkeyMain': `全域熱鍵只支援字母、數字或 F1–F24`,
        'rec.hint.needModifier': `至少加一個修飾鍵（Ctrl / Alt / Shift / Win）`,
        'rec.hint.cleared': `已清空`,
        'rec.aria': `{label}錄製：目前 {value}`,
        'rec.ariaEmpty': `未設定`,
        'rec.label.keymap': `{label}鍵`,
        'rec.label.fallback': `按鍵`,
        'field.panelOpacity': `面板透明度`,
        'hint.panelOpacity': `0.55–1，框選後輸入列的整體不透明度`,
        'field.panelWidth': `面板寬度`,
        'field.panelOffset': `面板距選區`,
        'field.panelMemory': `記住面板位置`,
        'hint.panelMemory': `拖過的位置寫進 panel-pos.json，下次沿用`,
        'field.panelPos': `面板位置`,
        'field.inputHistory': `輸入歷史`,
        'hint.inputHistory': `0–20 筆，面板裡 ↑/↓ 翻歷史`,
        'field.accent': `主題色`,
        'field.dim': `遮罩濃度`,
        'check.on': `開啟`,
        'check.off': `關閉`,
        'unit.entries': `{count} 筆`,
        'unit.px': `{value} px`,
        'unit.percent': `{value}%`,
        'field.targetMode': `目標模式`,
        'hint.targetMode': `預設「新建對話」，不會順手把你的任務塞進別人的對話`,
        'targetMode.new': `新建對話（預設）`,
        'targetMode.auto': `最新 / 最近活躍對話`,
        'targetMode.queue': `進行中的對話（排隊）`,
        'targetMode.session': `固定某個對話`,
        'field.targetSession': `目標對話`,
        'hint.targetSession': `固定對話必須選一個；沒選之前儲存會被攔下`,
        'targetSession.none': `（未選擇）`,
        'targetSession.offline': `（未開啟）`,
        'err.sessionMissing.inline': `session 模式還沒選對話：先在「目標對話」裡選一個，否則儲存會被攔下。`,
        'field.askPath': `工作目錄`,
        'hint.askPath': `關掉它，派送時就不會突然跳出一個沒人告訴你的路徑面板`,
        'check.askPath': `派送前詢問工作目錄（預設關）`,
        'field.context': `附帶脈絡`,
        'check.ocr': `本機 OCR`,
        'check.windowInfo': `視窗全文`,
        'check.attachImage': `附帶截圖`,
        'keymap.dispatch': `派送`,
        'keymap.shot': `再截一張`,
        'keymap.note': `加備註`,
        'keymap.cycle': `下一個目標`,
        'keymap.cycleBack': `上一個目標`,
        'keymap.cancel': `取消`,
        'hint.keymap': `預設：{dispatch} 派送 · {shot} 再截一張 · {note} 加備註 · {cycle} 換目標 · {cancel} 取消`,
        'field.language': `介面語言`,
        'field.displayName': `顯示名稱`,
        'hint.displayName': `設定頁面、側欄、抽屜標題都讀這個`,
        'field.placeholder': `輸入框提示`,
        'hint.placeholder': `留空用語言預設文案`,
        'placeholder.input': `說一句：查這個錯誤並修好`,
        'field.overlayHint': `框選提示`,
        'hint.overlayHint': `留空用語言預設文案`,
        'placeholder.overlay': `框選要送走的區域 · Esc 取消`,
        'status.pending': `待儲存：{count} 項`,
        'status.noChanges': `沒有變更`,
        'status.nothingToSend': `沒有可送出的變更`,
        'status.saving': `儲存中…`,
        'status.sessionMissing': `session 模式還沒選對話，先在上面選一個`,
        'status.needHotkey': `至少要留一個全域熱鍵`,
        'status.saveFail': `儲存失敗：{error}`,
        'status.savedOk': `已儲存 · 實際熱鍵 {hotkey}`,
        'status.savedUnknown': `已儲存 · 但讀不到執行狀態（/state 沒有回應）`,
        'status.savedNoReady': `已儲存，但擷取助手沒起來：{error}`,
        'status.helperNoReady': `助手沒有回報 ready`,
        'status.saved': `已儲存`,
        'status.warnAppend': `{text}；宿主提示：{list}`,
        'status.droppedAppend': `{text}；舊版宿主丟棄了 {keys}，重新啟動 DSH 後生效`,
        'status.writeFailed': `寫入失敗：settings.json 不可寫，本次修改只留在記憶體`,
        'sep.list': `、`,
        'sep.semicolon': `；`,
        'footer.empty': `還沒有框選紀錄`,
        'footer.last': `上次 {time}`,
        'footer.lastUnknown': `上次 時間未知`,
        'footer.failed': `派送失敗：{error}`,
        'footer.delivered': `已送達 {title}`,
        'footer.deliveredNoTitle': `已送達（沒取到對話標題）`,
        'footer.chars': `{count} 字元`,
        'footer.shots': `{count} 張截圖`,
        'header.title': `{name}：點一下框選{suffix}，右鍵開啟設定`,
        'header.hotkeySuffix': `（熱鍵 {hotkey}）`,
        'header.aria': `{name}：框選螢幕並送到目前的對話`,
        'reset.ok': `面板位置已重設`,
        'reset.fail': `重設失敗：{error}`,
      },
      en: {
        'brand.name': `Frame & Send`,
        'card.title': `{name} settings`,
        'card.subtitle': `Frame any region on screen, say one line, and it lands in the current chat — no screenshot, no terminal paste.`,
        'card.sub.loading': `Loading…`,
        'card.sub.failed': `Load failed`,
        'card.sub.targets': `{count} chats`,
        'card.closeTitle': `Close (Esc)`,
        'card.closeAria': `Close settings`,
        'card.accentDot': `Accent colour preview`,
        'state.ready': `Capture helper ready`,
        'state.notReady': `Capture helper not ready`,
        'state.notRunning': `Capture helper not running`,
        'warn.stale': `The host half is still the old build (the plugin updated without a restart): saving new fields, Capture now, Test hotkey and Reset position will not work. Double-click 重启DSH.cmd, then reload this page.`,
        'warn.notReady': `Capture helper not ready: {error}`,
        'warn.restarts': `The capture helper restarted {count} time(s){suffix}. This happens when another program holds the hotkey.`,
        'warn.restarts.ready': ` (ready now)`,
        'warn.restarts.notReady': ` (not up yet)`,
        'warn.host': `Host notice: {list}`,
        'warn.readFailed': `Could not read the plugin state (the host routes may not be up yet)`,
        'warn.settingsOnly': `The settings route did not respond; showing the snapshot from /state`,
        'warn.staleAction': `The host half is still the old build; this button needs a DSH restart (double-click 重启DSH.cmd)`,
        'action.capture': `Capture now`,
        'action.capture.busy': `Starting…`,
        'action.probe': `Test hotkey`,
        'action.probe.busy': `Testing…`,
        'action.reload': `Reload`,
        'action.openSettings': `Open settings`,
        'action.addHotkey': `+ Add fallback hotkey`,
        'action.delete': `Remove`,
        'action.delete.title': `Remove this row`,
        'action.delete.disabled': `Keep at least one hotkey`,
        'action.resetPanel': `Reset position`,
        'action.resetKeymap': `Restore default keys`,
        'action.save': `Save`,
        'action.saveCount': `Save {count} change(s)`,
        'action.save.busy': `Saving…`,
        'action.save.title': `Save (only changed fields are sent)`,
        'action.save.titleBlocked': `session mode needs a chat first`,
        'live.hotkey': `Active hotkey: `,
        'live.none': `(not registered)`,
        'capture.ok': `Capture started — check your screen`,
        'capture.fail': `Capture failed: {error}`,
        'probe.ok': `Can register: {hotkey}`,
        'probe.fail': `Registration failed: {error}`,
        'probe.occupied': `taken by another program`,
        'err.noResponse': `no response from the host`,
        'err.badJson': `response is not valid JSON`,
        'section.hotkeys': `Hotkeys`,
        'section.panel': `Panel`,
        'section.target': `Delivery target`,
        'section.keymap': `In-panel keys`,
        'section.copy': `Copy`,
        'field.hotkey.main': `Primary hotkey`,
        'field.hotkey.backup': `Fallback hotkey {index}`,
        'field.hotkey.add': `Add`,
        'hint.hotkey.main': `Global; click the box and press the combination. Esc stops recording, Backspace clears.`,
        'hint.hotkey.max': `up to {count}`,
        'rec.placeholder': `Click, then press keys`,
        'rec.recording': `Press keys…`,
        'rec.title': `Click, then press the combination; Esc stops recording, Backspace clears`,
        'rec.titleRecording': `Press keys…`,
        'rec.hint.start': `Press keys… (Esc stops, Backspace clears)`,
        'rec.hint.modifierOnly': `Now press the main key (letter / digit / F1–F24 / Enter / Tab / arrows)…`,
        'rec.hint.unknown': `That key cannot be recorded — try another`,
        'rec.hint.hotkeyMain': `Global hotkeys only accept letters, digits or F1–F24`,
        'rec.hint.needModifier': `Add at least one modifier (Ctrl / Alt / Shift / Win)`,
        'rec.hint.cleared': `Cleared`,
        'rec.aria': `{label} recorder: currently {value}`,
        'rec.ariaEmpty': `not set`,
        'rec.label.keymap': `{label} key`,
        'rec.label.fallback': `Key`,
        'field.panelOpacity': `Panel opacity`,
        'hint.panelOpacity': `0.55–1, opacity of the whole input bar after framing`,
        'field.panelWidth': `Panel width`,
        'field.panelOffset': `Gap below selection`,
        'field.panelMemory': `Remember panel position`,
        'hint.panelMemory': `The dragged position is written to panel-pos.json and reused next time`,
        'field.panelPos': `Panel position`,
        'field.inputHistory': `Input history`,
        'hint.inputHistory': `0–20 entries; ↑/↓ cycles history in the panel`,
        'field.accent': `Accent colour`,
        'field.dim': `Overlay dim`,
        'check.on': `On`,
        'check.off': `Off`,
        'unit.entries': `{count} entries`,
        'unit.px': `{value} px`,
        'unit.percent': `{value}%`,
        'field.targetMode': `Target mode`,
        'hint.targetMode': `Defaults to “New chat”, so a task never lands in someone else’s conversation`,
        'targetMode.new': `New chat (default)`,
        'targetMode.auto': `Latest / most recent chat`,
        'targetMode.queue': `Busy chat (queue)`,
        'targetMode.session': `A pinned chat`,
        'field.targetSession': `Target chat`,
        'hint.targetSession': `A pinned chat must be chosen; saving is blocked until then`,
        'targetSession.none': `(none)`,
        'targetSession.offline': ` (not open)`,
        'err.sessionMissing.inline': `session mode has no chat yet: pick one under “Target chat”, otherwise saving is blocked.`,
        'field.askPath': `Working directory`,
        'hint.askPath': `Leave it off and dispatching will not pop an unexplained path panel`,
        'check.askPath': `Ask for a working directory before dispatch (off by default)`,
        'field.context': `Extra context`,
        'check.ocr': `Local OCR`,
        'check.windowInfo': `Window text`,
        'check.attachImage': `Attach screenshot`,
        'keymap.dispatch': `Dispatch`,
        'keymap.shot': `Capture again`,
        'keymap.note': `Add a note`,
        'keymap.cycle': `Next target`,
        'keymap.cycleBack': `Previous target`,
        'keymap.cancel': `Cancel`,
        'hint.keymap': `Defaults: {dispatch} dispatch · {shot} capture again · {note} add a note · {cycle} next target · {cancel} cancel`,
        'field.language': `Language`,
        'field.displayName': `Display name`,
        'hint.displayName': `Used by the settings page, the nav entry and the drawer title`,
        'field.placeholder': `Input placeholder`,
        'hint.placeholder': `Empty falls back to the language default`,
        'placeholder.input': `Say one line: look at this error and fix it`,
        'field.overlayHint': `Overlay hint`,
        'hint.overlayHint': `Empty falls back to the language default`,
        'placeholder.overlay': `Frame the area to send · Esc to cancel`,
        'status.pending': `Unsaved: {count}`,
        'status.noChanges': `No changes`,
        'status.nothingToSend': `Nothing to submit`,
        'status.saving': `Saving…`,
        'status.sessionMissing': `session mode has no chat yet — pick one above`,
        'status.needHotkey': `Keep at least one global hotkey`,
        'status.saveFail': `Save failed: {error}`,
        'status.savedOk': `Saved · active hotkey {hotkey}`,
        'status.savedUnknown': `Saved · but the runtime state is unreadable (/state did not respond)`,
        'status.savedNoReady': `Saved, but the capture helper did not start: {error}`,
        'status.helperNoReady': `the helper never reported ready`,
        'status.saved': `Saved`,
        'status.warnAppend': `{text}; host notice: {list}`,
        'status.droppedAppend': `{text}; the old host dropped {keys} — restart DSH to apply`,
        'status.writeFailed': `Write failed: settings.json is not writable, this change only lives in memory`,
        'sep.list': `, `,
        'sep.semicolon': `; `,
        'footer.empty': `No capture yet`,
        'footer.last': `Last {time}`,
        'footer.lastUnknown': `Last time unknown`,
        'footer.failed': `Delivery failed: {error}`,
        'footer.delivered': `Delivered to {title}`,
        'footer.deliveredNoTitle': `Delivered (chat title unavailable)`,
        'footer.chars': `{count} chars`,
        'footer.shots': `{count} shots`,
        'header.title': `{name}: click to frame{suffix}, right-click for settings`,
        'header.hotkeySuffix': ` (hotkey {hotkey})`,
        'header.aria': `{name}: frame the screen and send it to this chat`,
        'reset.ok': `Panel position reset`,
        'reset.fail': `Reset failed: {error}`,
      },
      ja: {
        'brand.name': `Frame & Send`,
        'card.title': `{name} の設定`,
        'card.subtitle': `画面の任意の範囲を囲んで一言添えるだけ。そのまま今のチャットへ —— スクショを撮ってターミナルに貼る必要はありません。`,
        'card.sub.loading': `読み込み中…`,
        'card.sub.failed': `読み込み失敗`,
        'card.sub.targets': `{count} 件のチャット`,
        'card.closeTitle': `閉じる（Esc）`,
        'card.closeAria': `設定を閉じる`,
        'card.accentDot': `テーマ色（accent）のプレビュー`,
        'state.ready': `キャプチャ補助は準備完了`,
        'state.notReady': `キャプチャ補助は未準備`,
        'state.notRunning': `キャプチャ補助は停止中`,
        'warn.stale': `ホスト側が旧ビルドのままです（プラグイン更新後に再起動していません）：新しい項目の保存・今すぐ囲む・ホットキーのテスト・位置のリセットは効きません。重启DSH.cmd をダブルクリックしてからこのページを再読み込みしてください。`,
        'warn.notReady': `キャプチャ補助が未準備です：{error}`,
        'warn.restarts': `キャプチャ補助が {count} 回再起動しました{suffix}。他のアプリがホットキーを占有しているとこうなります。`,
        'warn.restarts.ready': `（現在は準備完了）`,
        'warn.restarts.notReady': `（まだ起動していません）`,
        'warn.host': `ホストからの通知：{list}`,
        'warn.readFailed': `プラグインの状態を取得できませんでした（ホストのルートがまだ起動していない可能性があります）`,
        'warn.settingsOnly': `設定 API が応答しません。以下は /state のスナップショットです`,
        'warn.staleAction': `ホスト側が旧ビルドのままです。このボタンは DSH の再起動後に有効になります（重启DSH.cmd をダブルクリック）`,
        'action.capture': `今すぐ囲む`,
        'action.capture.busy': `起動中…`,
        'action.probe': `ホットキーを試す`,
        'action.probe.busy': `試しています…`,
        'action.reload': `再読み込み`,
        'action.openSettings': `設定を開く`,
        'action.addHotkey': `+ 予備ホットキーを追加`,
        'action.delete': `削除`,
        'action.delete.title': `この行を削除`,
        'action.delete.disabled': `ホットキーは 1 つ以上必要です`,
        'action.resetPanel': `位置をリセット`,
        'action.resetKeymap': `既定のキーに戻す`,
        'action.save': `保存`,
        'action.saveCount': `{count} 件を保存`,
        'action.save.busy': `保存中…`,
        'action.save.title': `保存（変更した項目だけ送信します）`,
        'action.save.titleBlocked': `session モードでは先にチャットを選んでください`,
        'live.hotkey': `有効なホットキー：`,
        'live.none': `（登録できませんでした）`,
        'capture.ok': `範囲選択を開始しました。画面を確認してください`,
        'capture.fail': `起動に失敗：{error}`,
        'probe.ok': `登録できます：{hotkey}`,
        'probe.fail': `登録に失敗：{error}`,
        'probe.occupied': `他のアプリが占有しています`,
        'err.noResponse': `ホストから応答がありません`,
        'err.badJson': `応答が正しい JSON ではありません`,
        'section.hotkeys': `ホットキー`,
        'section.panel': `パネル`,
        'section.target': `送信先`,
        'section.keymap': `パネル内キー`,
        'section.copy': `文言`,
        'field.hotkey.main': `メインホットキー`,
        'field.hotkey.backup': `予備ホットキー {index}`,
        'field.hotkey.add': `追加`,
        'hint.hotkey.main': `全体で有効。入力欄をクリックしてからキーを押します。Esc で録音終了、Backspace で消去。`,
        'hint.hotkey.max': `最大 {count} 個`,
        'rec.placeholder': `クリックしてキーを押す`,
        'rec.recording': `キーを押してください…`,
        'rec.title': `クリックしてからキーを押します。Esc で録音終了、Backspace で消去`,
        'rec.titleRecording': `キーを押してください…`,
        'rec.hint.start': `キーを押してください…（Esc で終了、Backspace で消去）`,
        'rec.hint.modifierOnly': `続けてメインキーを押してください（英数字 / F1–F24 / Enter / Tab / 矢印キー）…`,
        'rec.hint.unknown': `このキーは登録できません。別のキーを試してください`,
        'rec.hint.hotkeyMain': `グローバルホットキーは英字・数字・F1–F24 のみ対応です`,
        'rec.hint.needModifier': `修飾キーを 1 つ以上追加してください（Ctrl / Alt / Shift / Win）`,
        'rec.hint.cleared': `消去しました`,
        'rec.aria': `{label}の録音：現在 {value}`,
        'rec.ariaEmpty': `未設定`,
        'rec.label.keymap': `{label}キー`,
        'rec.label.fallback': `キー`,
        'field.panelOpacity': `パネルの不透明度`,
        'hint.panelOpacity': `0.55–1。囲んだあとの入力バー全体の不透明度`,
        'field.panelWidth': `パネル幅`,
        'field.panelOffset': `選択範囲との間隔`,
        'field.panelMemory': `パネル位置を記憶`,
        'hint.panelMemory': `ドラッグした位置を panel-pos.json に保存し、次回も使います`,
        'field.panelPos': `パネル位置`,
        'field.inputHistory': `入力履歴`,
        'hint.inputHistory': `0–20 件。パネル内で ↑/↓ により履歴を切り替えます`,
        'field.accent': `テーマ色`,
        'field.dim': `マスクの濃さ`,
        'check.on': `オン`,
        'check.off': `オフ`,
        'unit.entries': `{count} 件`,
        'unit.px': `{value} px`,
        'unit.percent': `{value}%`,
        'field.targetMode': `送信先モード`,
        'hint.targetMode': `既定は「新しいチャット」。他人の会話にタスクを紛れ込ませません`,
        'targetMode.new': `新しいチャット（既定）`,
        'targetMode.auto': `最新 / 直近のチャット`,
        'targetMode.queue': `実行中のチャット（キュー）`,
        'targetMode.session': `特定のチャットを固定`,
        'field.targetSession': `送信先チャット`,
        'hint.targetSession': `固定する場合は 1 つ選んでください。未選択のまま保存すると止められます`,
        'targetSession.none': `（未選択）`,
        'targetSession.offline': `（未オープン）`,
        'err.sessionMissing.inline': `session モードでチャットが未選択です：「送信先チャット」で選んでください。選ばないと保存できません。`,
        'field.askPath': `作業ディレクトリ`,
        'hint.askPath': `オフにすると、送信時に説明のないパス選択パネルが勝手に出ません`,
        'check.askPath': `送信前に作業ディレクトリを確認する（既定はオフ）`,
        'field.context': `追加コンテキスト`,
        'check.ocr': `ローカル OCR`,
        'check.windowInfo': `ウィンドウ全文`,
        'check.attachImage': `スクリーンショットを添付`,
        'keymap.dispatch': `送信`,
        'keymap.shot': `もう一枚`,
        'keymap.note': `メモを追加`,
        'keymap.cycle': `次のターゲット`,
        'keymap.cycleBack': `前のターゲット`,
        'keymap.cancel': `キャンセル`,
        'hint.keymap': `既定：{dispatch} 送信 · {shot} もう一枚 · {note} メモ · {cycle} 次へ · {cancel} キャンセル`,
        'field.language': `表示言語`,
        'field.displayName': `表示名`,
        'hint.displayName': `設定ページ・ナビ・ドロワーのタイトルがこの名前を使います`,
        'field.placeholder': `入力欄のプレースホルダー`,
        'hint.placeholder': `空欄なら言語ごとの既定文言`,
        'placeholder.input': `ひとこと：このエラーを見て直して`,
        'field.overlayHint': `範囲選択のヒント`,
        'hint.overlayHint': `空欄なら言語ごとの既定文言`,
        'placeholder.overlay': `送る範囲を囲んでください · Esc でキャンセル`,
        'status.pending': `未保存：{count} 件`,
        'status.noChanges': `変更はありません`,
        'status.nothingToSend': `送信する変更がありません`,
        'status.saving': `保存中…`,
        'status.sessionMissing': `session モードでチャットが未選択です。上で選んでください`,
        'status.needHotkey': `グローバルホットキーを 1 つ以上残してください`,
        'status.saveFail': `保存に失敗：{error}`,
        'status.savedOk': `保存しました · 有効なホットキー {hotkey}`,
        'status.savedUnknown': `保存しました · ただし実行状態を読めません（/state が応答しません）`,
        'status.savedNoReady': `保存しましたが、キャプチャ補助が起動しません：{error}`,
        'status.helperNoReady': `補助から ready が来ていません`,
        'status.saved': `保存しました`,
        'status.warnAppend': `{text}；ホストからの通知：{list}`,
        'status.droppedAppend': `{text}；旧ホストが {keys} を破棄しました。DSH を再起動すると反映されます`,
        'status.writeFailed': `書き込み失敗：settings.json に書けません。今回の変更はメモリ上だけです`,
        'sep.list': `、`,
        'sep.semicolon': `；`,
        'footer.empty': `まだ範囲選択の記録がありません`,
        'footer.last': `前回 {time}`,
        'footer.lastUnknown': `前回 時刻不明`,
        'footer.failed': `送信失敗：{error}`,
        'footer.delivered': `{title} に送信済み`,
        'footer.deliveredNoTitle': `送信済み（チャット名が取れません）`,
        'footer.chars': `{count} 文字`,
        'footer.shots': `{count} 枚`,
        'header.title': `{name}：クリックで範囲選択{suffix}、右クリックで設定`,
        'header.hotkeySuffix': `（ホットキー {hotkey}）`,
        'header.aria': `{name}：画面を囲んでこのチャットに送信`,
        'reset.ok': `パネル位置をリセットしました`,
        'reset.fail': `リセット失敗：{error}`,
      },
      ko: {
        'brand.name': `Frame & Send`,
        'card.title': `{name} 설정`,
        'card.subtitle': `화면의 아무 영역이나 선택하고 한마디만 하면 현재 대화로 바로 들어갑니다 — 스크린샷을 찍어 터미널에 붙여넣을 필요가 없습니다.`,
        'card.sub.loading': `불러오는 중…`,
        'card.sub.failed': `불러오기 실패`,
        'card.sub.targets': `대화 {count}개`,
        'card.closeTitle': `닫기 (Esc)`,
        'card.closeAria': `설정 닫기`,
        'card.accentDot': `테마 색(accent) 미리보기`,
        'state.ready': `캡처 도우미 준비됨`,
        'state.notReady': `캡처 도우미 준비 안 됨`,
        'state.notRunning': `캡처 도우미 실행 중 아님`,
        'warn.stale': `호스트 쪽이 아직 예전 빌드입니다(플러그인 업데이트 후 재시작하지 않음): 새 항목 저장, 지금 선택, 단축키 테스트, 위치 초기화가 동작하지 않습니다. 重启DSH.cmd 를 두 번 클릭한 뒤 이 페이지를 새로 고치세요.`,
        'warn.notReady': `캡처 도우미가 준비되지 않았습니다: {error}`,
        'warn.restarts': `캡처 도우미가 {count}회 재시작했습니다{suffix}. 다른 프로그램이 단축키를 선점하면 이렇게 됩니다.`,
        'warn.restarts.ready': `(현재 준비됨)`,
        'warn.restarts.notReady': `(아직 뜨지 않음)`,
        'warn.host': `호스트 알림: {list}`,
        'warn.readFailed': `플러그인 상태를 읽지 못했습니다(호스트 라우트가 아직 준비되지 않았을 수 있습니다)`,
        'warn.settingsOnly': `설정 API가 응답하지 않습니다. 아래는 /state 스냅샷입니다`,
        'warn.staleAction': `호스트 쪽이 예전 빌드입니다. 이 버튼은 DSH를 재시작해야 동작합니다(重启DSH.cmd 두 번 클릭)`,
        'action.capture': `지금 선택`,
        'action.capture.busy': `시작 중…`,
        'action.probe': `단축키 테스트`,
        'action.probe.busy': `테스트 중…`,
        'action.reload': `새로 고침`,
        'action.openSettings': `설정 열기`,
        'action.addHotkey': `+ 보조 단축키 추가`,
        'action.delete': `삭제`,
        'action.delete.title': `이 줄 삭제`,
        'action.delete.disabled': `단축키는 하나 이상 남겨야 합니다`,
        'action.resetPanel': `위치 초기화`,
        'action.resetKeymap': `기본 키로 복원`,
        'action.save': `저장`,
        'action.saveCount': `{count}개 저장`,
        'action.save.busy': `저장 중…`,
        'action.save.title': `저장(변경된 항목만 전송)`,
        'action.save.titleBlocked': `session 모드는 먼저 대화를 골라야 합니다`,
        'live.hotkey': `실제 단축키: `,
        'live.none': `(등록 실패)`,
        'capture.ok': `선택을 시작했습니다. 화면을 보세요`,
        'capture.fail': `시작 실패: {error}`,
        'probe.ok': `등록 가능: {hotkey}`,
        'probe.fail': `등록 실패: {error}`,
        'probe.occupied': `다른 프로그램이 사용 중`,
        'err.noResponse': `호스트 응답 없음`,
        'err.badJson': `응답이 올바른 JSON이 아닙니다`,
        'section.hotkeys': `단축키`,
        'section.panel': `패널`,
        'section.target': `전달 대상`,
        'section.keymap': `패널 내 키`,
        'section.copy': `문구`,
        'field.hotkey.main': `기본 단축키`,
        'field.hotkey.backup': `보조 단축키 {index}`,
        'field.hotkey.add': `추가`,
        'hint.hotkey.main': `전역 적용. 입력란을 클릭한 뒤 조합을 누르세요. Esc는 녹화 종료, Backspace는 지우기.`,
        'hint.hotkey.max': `최대 {count}개`,
        'rec.placeholder': `클릭 후 키를 누르세요`,
        'rec.recording': `키를 누르세요…`,
        'rec.title': `클릭한 뒤 조합을 누르세요. Esc는 녹화 종료, Backspace는 지우기`,
        'rec.titleRecording': `키를 누르세요…`,
        'rec.hint.start': `키를 누르세요… (Esc 종료, Backspace 지우기)`,
        'rec.hint.modifierOnly': `이어서 기본 키를 누르세요(영문/숫자 / F1–F24 / Enter / Tab / 방향키)…`,
        'rec.hint.unknown': `이 키는 기록할 수 없습니다. 다른 키를 시도하세요`,
        'rec.hint.hotkeyMain': `전역 단축키는 영문, 숫자, F1–F24만 지원합니다`,
        'rec.hint.needModifier': `수정 키를 하나 이상 추가하세요(Ctrl / Alt / Shift / Win)`,
        'rec.hint.cleared': `지웠습니다`,
        'rec.aria': `{label} 녹화: 현재 {value}`,
        'rec.ariaEmpty': `설정 안 됨`,
        'rec.label.keymap': `{label} 키`,
        'rec.label.fallback': `키`,
        'field.panelOpacity': `패널 불투명도`,
        'hint.panelOpacity': `0.55–1, 선택 후 입력 바 전체의 불투명도`,
        'field.panelWidth': `패널 너비`,
        'field.panelOffset': `선택 영역과의 간격`,
        'field.panelMemory': `패널 위치 기억`,
        'hint.panelMemory': `드래그한 위치를 panel-pos.json에 저장해 다음에 사용합니다`,
        'field.panelPos': `패널 위치`,
        'field.inputHistory': `입력 기록`,
        'hint.inputHistory': `0–20개. 패널에서 ↑/↓로 기록을 넘깁니다`,
        'field.accent': `테마 색`,
        'field.dim': `마스크 농도`,
        'check.on': `켜짐`,
        'check.off': `꺼짐`,
        'unit.entries': `{count}개`,
        'unit.px': `{value} px`,
        'unit.percent': `{value}%`,
        'field.targetMode': `대상 모드`,
        'hint.targetMode': `기본값은 '새 대화'라서 남의 대화에 작업이 끼어들지 않습니다`,
        'targetMode.new': `새 대화(기본)`,
        'targetMode.auto': `최신 / 최근 대화`,
        'targetMode.queue': `진행 중인 대화(대기열)`,
        'targetMode.session': `특정 대화 고정`,
        'field.targetSession': `대상 대화`,
        'hint.targetSession': `고정하려면 하나를 골라야 합니다. 고르지 않으면 저장이 막힙니다`,
        'targetSession.none': `(선택 안 함)`,
        'targetSession.offline': ` (열려 있지 않음)`,
        'err.sessionMissing.inline': `session 모드에 대화가 없습니다: '대상 대화'에서 하나 고르세요. 고르지 않으면 저장이 막힙니다.`,
        'field.askPath': `작업 폴더`,
        'hint.askPath': `꺼 두면 전달할 때 설명 없는 경로 패널이 갑자기 뜨지 않습니다`,
        'check.askPath': `전달 전에 작업 폴더 묻기(기본 꺼짐)`,
        'field.context': `추가 컨텍스트`,
        'check.ocr': `로컬 OCR`,
        'check.windowInfo': `창 전체 텍스트`,
        'check.attachImage': `스크린샷 첨부`,
        'keymap.dispatch': `전달`,
        'keymap.shot': `한 장 더`,
        'keymap.note': `메모 추가`,
        'keymap.cycle': `다음 대상`,
        'keymap.cycleBack': `이전 대상`,
        'keymap.cancel': `취소`,
        'hint.keymap': `기본값: {dispatch} 전달 · {shot} 한 장 더 · {note} 메모 · {cycle} 다음 대상 · {cancel} 취소`,
        'field.language': `인터페이스 언어`,
        'field.displayName': `표시 이름`,
        'hint.displayName': `설정 페이지, 내비게이션, 드로어 제목이 이 값을 씁니다`,
        'field.placeholder': `입력란 안내 문구`,
        'hint.placeholder': `비우면 언어 기본 문구를 사용합니다`,
        'placeholder.input': `한 줄로: 이 오류를 보고 고쳐줘`,
        'field.overlayHint': `선택 안내 문구`,
        'hint.overlayHint': `비우면 언어 기본 문구를 사용합니다`,
        'placeholder.overlay': `보낼 영역을 선택하세요 · Esc 취소`,
        'status.pending': `저장 안 됨: {count}개`,
        'status.noChanges': `변경 없음`,
        'status.nothingToSend': `보낼 변경이 없습니다`,
        'status.saving': `저장 중…`,
        'status.sessionMissing': `session 모드에 대화가 없습니다. 위에서 고르세요`,
        'status.needHotkey': `전역 단축키를 하나 이상 남기세요`,
        'status.saveFail': `저장 실패: {error}`,
        'status.savedOk': `저장됨 · 실제 단축키 {hotkey}`,
        'status.savedUnknown': `저장됨 · 다만 실행 상태를 읽을 수 없습니다(/state 무응답)`,
        'status.savedNoReady': `저장했지만 캡처 도우미가 뜨지 않았습니다: {error}`,
        'status.helperNoReady': `도우미가 ready를 보고하지 않았습니다`,
        'status.saved': `저장됨`,
        'status.warnAppend': `{text}; 호스트 알림: {list}`,
        'status.droppedAppend': `{text}; 예전 호스트가 {keys}를 버렸습니다. DSH 재시작 후 적용됩니다`,
        'status.writeFailed': `쓰기 실패: settings.json에 쓸 수 없습니다. 이번 변경은 메모리에만 적용됩니다`,
        'sep.list': `, `,
        'sep.semicolon': `; `,
        'footer.empty': `아직 선택 기록이 없습니다`,
        'footer.last': `마지막 {time}`,
        'footer.lastUnknown': `마지막 시간 알 수 없음`,
        'footer.failed': `전달 실패: {error}`,
        'footer.delivered': `{title}에 전달됨`,
        'footer.deliveredNoTitle': `전달됨(대화 제목을 못 가져옴)`,
        'footer.chars': `{count}자`,
        'footer.shots': `{count}장`,
        'header.title': `{name}: 클릭하면 영역 선택{suffix}, 우클릭하면 설정`,
        'header.hotkeySuffix': ` (단축키 {hotkey})`,
        'header.aria': `{name}: 화면을 선택해 이 대화로 보냅니다`,
        'reset.ok': `패널 위치를 초기화했습니다`,
        'reset.fail': `초기화 실패: {error}`,
      },
      es: {
        'brand.name': `Frame & Send`,
        'card.title': `Ajustes de {name}`,
        'card.subtitle': `Enmarca cualquier zona de la pantalla, di una frase y aparece en el chat actual: sin captura, sin pegar en la terminal.`,
        'card.sub.loading': `Cargando…`,
        'card.sub.failed': `Error de carga`,
        'card.sub.targets': `{count} chats`,
        'card.closeTitle': `Cerrar (Esc)`,
        'card.closeAria': `Cerrar ajustes`,
        'card.accentDot': `Vista previa del color de acento`,
        'state.ready': `Ayudante de captura listo`,
        'state.notReady': `Ayudante de captura no listo`,
        'state.notRunning': `Ayudante de captura detenido`,
        'warn.stale': `El lado host sigue en la versión anterior (el plugin se actualizó sin reiniciar): guardar campos nuevos, Capturar ahora, Probar atajo y Restablecer posición no funcionarán. Haz doble clic en 重启DSH.cmd y recarga esta página.`,
        'warn.notReady': `Ayudante de captura no listo: {error}`,
        'warn.restarts': `El ayudante de captura se reinició {count} vez/veces{suffix}. Pasa cuando otro programa ocupa el atajo.`,
        'warn.restarts.ready': ` (ya está listo)`,
        'warn.restarts.notReady': ` (aún no arranca)`,
        'warn.host': `Aviso del host: {list}`,
        'warn.readFailed': `No se pudo leer el estado del plugin (puede que las rutas del host aún no estén activas)`,
        'warn.settingsOnly': `La ruta de ajustes no responde; se muestra la instantánea de /state`,
        'warn.staleAction': `El lado host sigue en la versión anterior; este botón necesita reiniciar DSH (doble clic en 重启DSH.cmd)`,
        'action.capture': `Capturar ahora`,
        'action.capture.busy': `Iniciando…`,
        'action.probe': `Probar atajo`,
        'action.probe.busy': `Probando…`,
        'action.reload': `Recargar`,
        'action.openSettings': `Abrir ajustes`,
        'action.addHotkey': `+ Añadir atajo alternativo`,
        'action.delete': `Quitar`,
        'action.delete.title': `Quitar esta fila`,
        'action.delete.disabled': `Deja al menos un atajo`,
        'action.resetPanel': `Restablecer posición`,
        'action.resetKeymap': `Restaurar teclas por defecto`,
        'action.save': `Guardar`,
        'action.saveCount': `Guardar {count} cambio(s)`,
        'action.save.busy': `Guardando…`,
        'action.save.title': `Guardar (solo se envían los campos cambiados)`,
        'action.save.titleBlocked': `el modo session necesita un chat`,
        'live.hotkey': `Atajo activo: `,
        'live.none': `(no registrado)`,
        'capture.ok': `Captura iniciada; mira la pantalla`,
        'capture.fail': `Error al iniciar: {error}`,
        'probe.ok': `Se puede registrar: {hotkey}`,
        'probe.fail': `Error de registro: {error}`,
        'probe.occupied': `lo usa otro programa`,
        'err.noResponse': `sin respuesta del host`,
        'err.badJson': `la respuesta no es JSON válido`,
        'section.hotkeys': `Atajos`,
        'section.panel': `Panel`,
        'section.target': `Destino`,
        'section.keymap': `Teclas del panel`,
        'section.copy': `Textos`,
        'field.hotkey.main': `Atajo principal`,
        'field.hotkey.backup': `Atajo alternativo {index}`,
        'field.hotkey.add': `Añadir`,
        'hint.hotkey.main': `Global; haz clic en la caja y pulsa la combinación. Esc detiene la grabación, Backspace borra.`,
        'hint.hotkey.max': `hasta {count}`,
        'rec.placeholder': `Haz clic y pulsa teclas`,
        'rec.recording': `Pulsa las teclas…`,
        'rec.title': `Haz clic y pulsa la combinación; Esc detiene la grabación, Backspace borra`,
        'rec.titleRecording': `Pulsa las teclas…`,
        'rec.hint.start': `Pulsa las teclas… (Esc detiene, Backspace borra)`,
        'rec.hint.modifierOnly': `Ahora pulsa la tecla principal (letra / número / F1–F24 / Enter / Tab / flechas)…`,
        'rec.hint.unknown': `Esa tecla no se puede grabar; prueba otra`,
        'rec.hint.hotkeyMain': `Los atajos globales solo admiten letras, números o F1–F24`,
        'rec.hint.needModifier': `Añade al menos un modificador (Ctrl / Alt / Shift / Win)`,
        'rec.hint.cleared': `Borrado`,
        'rec.aria': `Grabador de {label}: ahora {value}`,
        'rec.ariaEmpty': `sin definir`,
        'rec.label.keymap': `Tecla {label}`,
        'rec.label.fallback': `Tecla`,
        'field.panelOpacity': `Opacidad del panel`,
        'hint.panelOpacity': `0.55–1, opacidad de toda la barra de entrada tras enmarcar`,
        'field.panelWidth': `Ancho del panel`,
        'field.panelOffset': `Separación con la selección`,
        'field.panelMemory': `Recordar posición del panel`,
        'hint.panelMemory': `La posición arrastrada se guarda en panel-pos.json y se reutiliza`,
        'field.panelPos': `Posición del panel`,
        'field.inputHistory': `Historial de entrada`,
        'hint.inputHistory': `0–20 entradas; ↑/↓ recorre el historial en el panel`,
        'field.accent': `Color de acento`,
        'field.dim': `Oscurecido de la máscara`,
        'check.on': `Activado`,
        'check.off': `Desactivado`,
        'unit.entries': `{count} entradas`,
        'unit.px': `{value} px`,
        'unit.percent': `{value}%`,
        'field.targetMode': `Modo de destino`,
        'hint.targetMode': `Por defecto «Chat nuevo», así la tarea nunca cae en la conversación de otro`,
        'targetMode.new': `Chat nuevo (por defecto)`,
        'targetMode.auto': `Chat más reciente / activo`,
        'targetMode.queue': `Chat ocupado (cola)`,
        'targetMode.session': `Un chat fijo`,
        'field.targetSession': `Chat de destino`,
        'hint.targetSession': `Un chat fijo debe elegirse; hasta entonces no se puede guardar`,
        'targetSession.none': `(ninguno)`,
        'targetSession.offline': ` (no abierto)`,
        'err.sessionMissing.inline': `el modo session no tiene chat: elige uno en «Chat de destino» o no se podrá guardar.`,
        'field.askPath': `Directorio de trabajo`,
        'hint.askPath': `Si lo dejas apagado, al enviar no aparecerá un panel de ruta sin explicación`,
        'check.askPath': `Preguntar el directorio de trabajo antes de enviar (apagado por defecto)`,
        'field.context': `Contexto extra`,
        'check.ocr': `OCR local`,
        'check.windowInfo': `Texto de la ventana`,
        'check.attachImage': `Adjuntar captura`,
        'keymap.dispatch': `Enviar`,
        'keymap.shot': `Otra captura`,
        'keymap.note': `Añadir nota`,
        'keymap.cycle': `Siguiente destino`,
        'keymap.cycleBack': `Destino anterior`,
        'keymap.cancel': `Cancelar`,
        'hint.keymap': `Por defecto: {dispatch} enviar · {shot} otra captura · {note} añadir nota · {cycle} siguiente · {cancel} cancelar`,
        'field.language': `Idioma`,
        'field.displayName': `Nombre visible`,
        'hint.displayName': `Lo usan la página de ajustes, la navegación y el título del panel`,
        'field.placeholder': `Texto del campo`,
        'hint.placeholder': `Vacío usa el texto por defecto del idioma`,
        'placeholder.input': `Di una frase: mira este error y arréglalo`,
        'field.overlayHint': `Texto del recuadro`,
        'hint.overlayHint': `Vacío usa el texto por defecto del idioma`,
        'placeholder.overlay': `Enmarca la zona a enviar · Esc para cancelar`,
        'status.pending': `Sin guardar: {count}`,
        'status.noChanges': `Sin cambios`,
        'status.nothingToSend': `Nada que enviar`,
        'status.saving': `Guardando…`,
        'status.sessionMissing': `el modo session no tiene chat; elige uno arriba`,
        'status.needHotkey': `Deja al menos un atajo global`,
        'status.saveFail': `Error al guardar: {error}`,
        'status.savedOk': `Guardado · atajo activo {hotkey}`,
        'status.savedUnknown': `Guardado · pero no se puede leer el estado (/state no responde)`,
        'status.savedNoReady': `Guardado, pero el ayudante no arrancó: {error}`,
        'status.helperNoReady': `el ayudante nunca informó ready`,
        'status.saved': `Guardado`,
        'status.warnAppend': `{text}; aviso del host: {list}`,
        'status.droppedAppend': `{text}; el host antiguo descartó {keys}: reinicia DSH para aplicarlo`,
        'status.writeFailed': `Error de escritura: settings.json no es escribible; el cambio solo vive en memoria`,
        'sep.list': `, `,
        'sep.semicolon': `; `,
        'footer.empty': `Todavía no hay capturas`,
        'footer.last': `Última {time}`,
        'footer.lastUnknown': `Última hora desconocida`,
        'footer.failed': `Error de envío: {error}`,
        'footer.delivered': `Entregado a {title}`,
        'footer.deliveredNoTitle': `Entregado (sin título del chat)`,
        'footer.chars': `{count} caracteres`,
        'footer.shots': `{count} capturas`,
        'header.title': `{name}: clic para enmarcar{suffix}, clic derecho para ajustes`,
        'header.hotkeySuffix': ` (atajo {hotkey})`,
        'header.aria': `{name}: enmarca la pantalla y la envía a este chat`,
        'reset.ok': `Posición del panel restablecida`,
        'reset.fail': `Error al restablecer: {error}`,
      },
      fr: {
        'brand.name': `Frame & Send`,
        'card.title': `Réglages de {name}`,
        'card.subtitle': `Encadrez n'importe quelle zone de l'écran, dites une phrase, et elle arrive dans la conversation en cours — sans capture ni copier-coller dans le terminal.`,
        'card.sub.loading': `Chargement…`,
        'card.sub.failed': `Échec du chargement`,
        'card.sub.targets': `{count} conversations`,
        'card.closeTitle': `Fermer (Échap)`,
        'card.closeAria': `Fermer les réglages`,
        'card.accentDot': `Aperçu de la couleur d'accent`,
        'state.ready': `Assistant de capture prêt`,
        'state.notReady': `Assistant de capture non prêt`,
        'state.notRunning': `Assistant de capture arrêté`,
        'warn.stale': `Le côté hôte est encore l'ancienne version (extension mise à jour sans redémarrage) : enregistrer de nouveaux champs, Capturer maintenant, Tester le raccourci et Réinitialiser la position ne fonctionneront pas. Double-cliquez sur 重启DSH.cmd puis rechargez cette page.`,
        'warn.notReady': `Assistant de capture non prêt : {error}`,
        'warn.restarts': `L'assistant de capture a redémarré {count} fois{suffix}. Cela arrive quand un autre programme occupe le raccourci.`,
        'warn.restarts.ready': ` (prêt maintenant)`,
        'warn.restarts.notReady': ` (pas encore démarré)`,
        'warn.host': `Message de l'hôte : {list}`,
        'warn.readFailed': `Impossible de lire l'état de l'extension (les routes de l'hôte ne sont peut-être pas encore actives)`,
        'warn.settingsOnly': `La route des réglages ne répond pas ; voici l'instantané de /state`,
        'warn.staleAction': `Le côté hôte est encore l'ancienne version ; ce bouton nécessite un redémarrage de DSH (double-clic sur 重启DSH.cmd)`,
        'action.capture': `Capturer maintenant`,
        'action.capture.busy': `Démarrage…`,
        'action.probe': `Tester le raccourci`,
        'action.probe.busy': `Test en cours…`,
        'action.reload': `Recharger`,
        'action.openSettings': `Ouvrir les réglages`,
        'action.addHotkey': `+ Ajouter un raccourci secondaire`,
        'action.delete': `Supprimer`,
        'action.delete.title': `Supprimer cette ligne`,
        'action.delete.disabled': `Gardez au moins un raccourci`,
        'action.resetPanel': `Réinitialiser la position`,
        'action.resetKeymap': `Rétablir les touches par défaut`,
        'action.save': `Enregistrer`,
        'action.saveCount': `Enregistrer {count} modification(s)`,
        'action.save.busy': `Enregistrement…`,
        'action.save.title': `Enregistrer (seuls les champs modifiés sont envoyés)`,
        'action.save.titleBlocked': `le mode session exige une conversation`,
        'live.hotkey': `Raccourci actif : `,
        'live.none': `(non enregistré)`,
        'capture.ok': `Capture lancée, regardez l'écran`,
        'capture.fail': `Échec du lancement : {error}`,
        'probe.ok': `Enregistrable : {hotkey}`,
        'probe.fail': `Échec de l'enregistrement : {error}`,
        'probe.occupied': `utilisé par un autre programme`,
        'err.noResponse': `aucune réponse de l'hôte`,
        'err.badJson': `la réponse n'est pas du JSON valide`,
        'section.hotkeys': `Raccourcis`,
        'section.panel': `Panneau`,
        'section.target': `Destination`,
        'section.keymap': `Touches du panneau`,
        'section.copy': `Textes`,
        'field.hotkey.main': `Raccourci principal`,
        'field.hotkey.backup': `Raccourci secondaire {index}`,
        'field.hotkey.add': `Ajouter`,
        'hint.hotkey.main': `Global ; cliquez dans la zone puis appuyez sur la combinaison. Échap arrête l'enregistrement, Retour arrière efface.`,
        'hint.hotkey.max': `jusqu'à {count}`,
        'rec.placeholder': `Cliquez puis appuyez sur les touches`,
        'rec.recording': `Appuyez sur les touches…`,
        'rec.title': `Cliquez puis appuyez sur la combinaison ; Échap arrête, Retour arrière efface`,
        'rec.titleRecording': `Appuyez sur les touches…`,
        'rec.hint.start': `Appuyez sur les touches… (Échap arrête, Retour arrière efface)`,
        'rec.hint.modifierOnly': `Appuyez maintenant sur la touche principale (lettre / chiffre / F1–F24 / Enter / Tab / flèches)…`,
        'rec.hint.unknown': `Cette touche ne peut pas être enregistrée, essayez-en une autre`,
        'rec.hint.hotkeyMain': `Les raccourcis globaux n'acceptent que lettres, chiffres ou F1–F24`,
        'rec.hint.needModifier': `Ajoutez au moins un modificateur (Ctrl / Alt / Maj / Win)`,
        'rec.hint.cleared': `Effacé`,
        'rec.aria': `Enregistreur {label} : actuellement {value}`,
        'rec.ariaEmpty': `non défini`,
        'rec.label.keymap': `Touche {label}`,
        'rec.label.fallback': `Touche`,
        'field.panelOpacity': `Opacité du panneau`,
        'hint.panelOpacity': `0,55–1, opacité de toute la barre de saisie après encadrement`,
        'field.panelWidth': `Largeur du panneau`,
        'field.panelOffset': `Écart sous la sélection`,
        'field.panelMemory': `Mémoriser la position du panneau`,
        'hint.panelMemory': `La position glissée est écrite dans panel-pos.json et réutilisée`,
        'field.panelPos': `Position du panneau`,
        'field.inputHistory': `Historique de saisie`,
        'hint.inputHistory': `0–20 entrées ; ↑/↓ parcourt l'historique dans le panneau`,
        'field.accent': `Couleur d'accent`,
        'field.dim': `Intensité du masque`,
        'check.on': `Activé`,
        'check.off': `Désactivé`,
        'unit.entries': `{count} entrées`,
        'unit.px': `{value} px`,
        'unit.percent': `{value} %`,
        'field.targetMode': `Mode de destination`,
        'hint.targetMode': `Par défaut « Nouvelle conversation », la tâche n'atterrit jamais chez quelqu'un d'autre`,
        'targetMode.new': `Nouvelle conversation (par défaut)`,
        'targetMode.auto': `Conversation la plus récente / active`,
        'targetMode.queue': `Conversation occupée (file d'attente)`,
        'targetMode.session': `Une conversation épinglée`,
        'field.targetSession': `Conversation cible`,
        'hint.targetSession': `Une conversation épinglée doit être choisie ; sinon l'enregistrement est bloqué`,
        'targetSession.none': `(aucune)`,
        'targetSession.offline': ` (non ouverte)`,
        'err.sessionMissing.inline': `le mode session n'a pas de conversation : choisissez-en une dans « Conversation cible », sinon l'enregistrement est bloqué.`,
        'field.askPath': `Répertoire de travail`,
        'hint.askPath': `Laissez décoché : l'envoi n'ouvrira pas un panneau de chemin inexpliqué`,
        'check.askPath': `Demander le répertoire de travail avant l'envoi (décoché par défaut)`,
        'field.context': `Contexte supplémentaire`,
        'check.ocr': `OCR local`,
        'check.windowInfo': `Texte de la fenêtre`,
        'check.attachImage': `Joindre la capture`,
        'keymap.dispatch': `Envoyer`,
        'keymap.shot': `Autre capture`,
        'keymap.note': `Ajouter une note`,
        'keymap.cycle': `Cible suivante`,
        'keymap.cycleBack': `Cible précédente`,
        'keymap.cancel': `Annuler`,
        'hint.keymap': `Par défaut : {dispatch} envoyer · {shot} autre capture · {note} ajouter une note · {cycle} cible suivante · {cancel} annuler`,
        'field.language': `Langue`,
        'field.displayName': `Nom affiché`,
        'hint.displayName': `Utilisé par la page de réglages, la navigation et le titre du tiroir`,
        'field.placeholder': `Texte indicatif`,
        'hint.placeholder': `Vide = texte par défaut de la langue`,
        'placeholder.input': `Dites une phrase : regarde cette erreur et corrige-la`,
        'field.overlayHint': `Texte du cadre`,
        'hint.overlayHint': `Vide = texte par défaut de la langue`,
        'placeholder.overlay': `Encadrez la zone à envoyer · Échap pour annuler`,
        'status.pending': `Non enregistré : {count}`,
        'status.noChanges': `Aucune modification`,
        'status.nothingToSend': `Rien à envoyer`,
        'status.saving': `Enregistrement…`,
        'status.sessionMissing': `le mode session n'a pas de conversation, choisissez-en une ci-dessus`,
        'status.needHotkey': `Gardez au moins un raccourci global`,
        'status.saveFail': `Échec de l'enregistrement : {error}`,
        'status.savedOk': `Enregistré · raccourci actif {hotkey}`,
        'status.savedUnknown': `Enregistré · mais l'état d'exécution est illisible (/state ne répond pas)`,
        'status.savedNoReady': `Enregistré, mais l'assistant de capture n'a pas démarré : {error}`,
        'status.helperNoReady': `l'assistant n'a jamais signalé ready`,
        'status.saved': `Enregistré`,
        'status.warnAppend': `{text} ; message de l'hôte : {list}`,
        'status.droppedAppend': `{text} ; l'ancien hôte a ignoré {keys} : redémarrez DSH pour appliquer`,
        'status.writeFailed': `Échec d'écriture : settings.json n'est pas inscriptible, la modification ne vit qu'en mémoire`,
        'sep.list': `, `,
        'sep.semicolon': ` ; `,
        'footer.empty': `Aucune capture pour l'instant`,
        'footer.last': `Dernière {time}`,
        'footer.lastUnknown': `Dernière heure inconnue`,
        'footer.failed': `Échec de l'envoi : {error}`,
        'footer.delivered': `Livré à {title}`,
        'footer.deliveredNoTitle': `Livré (titre de conversation indisponible)`,
        'footer.chars': `{count} caractères`,
        'footer.shots': `{count} captures`,
        'header.title': `{name} : cliquez pour encadrer{suffix}, clic droit pour les réglages`,
        'header.hotkeySuffix': ` (raccourci {hotkey})`,
        'header.aria': `{name} : encadrer l'écran et l'envoyer à cette conversation`,
        'reset.ok': `Position du panneau réinitialisée`,
        'reset.fail': `Échec de la réinitialisation : {error}`,
      },
      de: {
        'brand.name': `Frame & Send`,
        'card.title': `Einstellungen für {name}`,
        'card.subtitle': `Beliebigen Bildschirmbereich einrahmen, einen Satz sagen – schon ist er im aktuellen Chat. Kein Screenshot, kein Einfügen im Terminal.`,
        'card.sub.loading': `Wird geladen…`,
        'card.sub.failed': `Laden fehlgeschlagen`,
        'card.sub.targets': `{count} Chats`,
        'card.closeTitle': `Schließen (Esc)`,
        'card.closeAria': `Einstellungen schließen`,
        'card.accentDot': `Vorschau der Akzentfarbe`,
        'state.ready': `Aufnahmehelfer bereit`,
        'state.notReady': `Aufnahmehelfer nicht bereit`,
        'state.notRunning': `Aufnahmehelfer läuft nicht`,
        'warn.stale': `Die Host-Seite ist noch der alte Stand (Plugin aktualisiert, aber nicht neu gestartet): Speichern neuer Felder, Jetzt aufnehmen, Hotkey testen und Position zurücksetzen wirken nicht. Doppelklicke 重启DSH.cmd und lade die Seite neu.`,
        'warn.notReady': `Aufnahmehelfer nicht bereit: {error}`,
        'warn.restarts': `Der Aufnahmehelfer wurde {count} Mal neu gestartet{suffix}. Das passiert, wenn ein anderes Programm den Hotkey belegt.`,
        'warn.restarts.ready': ` (jetzt bereit)`,
        'warn.restarts.notReady': ` (noch nicht gestartet)`,
        'warn.host': `Hinweis des Hosts: {list}`,
        'warn.readFailed': `Der Plugin-Status ließ sich nicht lesen (die Host-Routen sind evtl. noch nicht aktiv)`,
        'warn.settingsOnly': `Die Einstellungsroute antwortet nicht; angezeigt wird der Stand aus /state`,
        'warn.staleAction': `Die Host-Seite ist noch der alte Stand; diese Schaltfläche braucht einen DSH-Neustart (Doppelklick auf 重启DSH.cmd)`,
        'action.capture': `Jetzt aufnehmen`,
        'action.capture.busy': `Startet…`,
        'action.probe': `Hotkey testen`,
        'action.probe.busy': `Teste…`,
        'action.reload': `Neu laden`,
        'action.openSettings': `Einstellungen öffnen`,
        'action.addHotkey': `+ Ausweich-Hotkey hinzufügen`,
        'action.delete': `Entfernen`,
        'action.delete.title': `Diese Zeile entfernen`,
        'action.delete.disabled': `Mindestens ein Hotkey muss bleiben`,
        'action.resetPanel': `Position zurücksetzen`,
        'action.resetKeymap': `Standardtasten wiederherstellen`,
        'action.save': `Speichern`,
        'action.saveCount': `{count} Änderung(en) speichern`,
        'action.save.busy': `Speichere…`,
        'action.save.title': `Speichern (nur geänderte Felder werden gesendet)`,
        'action.save.titleBlocked': `session-Modus braucht zuerst einen Chat`,
        'live.hotkey': `Aktiver Hotkey: `,
        'live.none': `(nicht registriert)`,
        'capture.ok': `Aufnahme gestartet – schau auf den Bildschirm`,
        'capture.fail': `Start fehlgeschlagen: {error}`,
        'probe.ok': `Registrierbar: {hotkey}`,
        'probe.fail': `Registrierung fehlgeschlagen: {error}`,
        'probe.occupied': `von einem anderen Programm belegt`,
        'err.noResponse': `keine Antwort vom Host`,
        'err.badJson': `Antwort ist kein gültiges JSON`,
        'section.hotkeys': `Hotkeys`,
        'section.panel': `Panel`,
        'section.target': `Ziel`,
        'section.keymap': `Tasten im Panel`,
        'section.copy': `Texte`,
        'field.hotkey.main': `Haupt-Hotkey`,
        'field.hotkey.backup': `Ausweich-Hotkey {index}`,
        'field.hotkey.add': `Hinzufügen`,
        'hint.hotkey.main': `Global; klicke in das Feld und drücke die Kombination. Esc beendet die Aufnahme, Backspace löscht.`,
        'hint.hotkey.max': `bis zu {count}`,
        'rec.placeholder': `Klicken, dann Tasten drücken`,
        'rec.recording': `Tasten drücken…`,
        'rec.title': `Klicken, dann die Kombination drücken; Esc beendet, Backspace löscht`,
        'rec.titleRecording': `Tasten drücken…`,
        'rec.hint.start': `Tasten drücken… (Esc beendet, Backspace löscht)`,
        'rec.hint.modifierOnly': `Jetzt die Haupttaste drücken (Buchstabe / Ziffer / F1–F24 / Enter / Tab / Pfeile)…`,
        'rec.hint.unknown': `Diese Taste lässt sich nicht aufnehmen, versuche eine andere`,
        'rec.hint.hotkeyMain': `Globale Hotkeys akzeptieren nur Buchstaben, Ziffern oder F1–F24`,
        'rec.hint.needModifier': `Mindestens einen Modifikator hinzufügen (Ctrl / Alt / Shift / Win)`,
        'rec.hint.cleared': `Gelöscht`,
        'rec.aria': `Aufnahme {label}: aktuell {value}`,
        'rec.ariaEmpty': `nicht gesetzt`,
        'rec.label.keymap': `Taste {label}`,
        'rec.label.fallback': `Taste`,
        'field.panelOpacity': `Panel-Deckkraft`,
        'hint.panelOpacity': `0,55–1, Deckkraft der gesamten Eingabeleiste nach dem Einrahmen`,
        'field.panelWidth': `Panel-Breite`,
        'field.panelOffset': `Abstand zur Auswahl`,
        'field.panelMemory': `Panel-Position merken`,
        'hint.panelMemory': `Die gezogene Position wird in panel-pos.json gespeichert und wiederverwendet`,
        'field.panelPos': `Panel-Position`,
        'field.inputHistory': `Eingabeverlauf`,
        'hint.inputHistory': `0–20 Einträge; ↑/↓ blättert im Panel durch den Verlauf`,
        'field.accent': `Akzentfarbe`,
        'field.dim': `Maskenstärke`,
        'check.on': `An`,
        'check.off': `Aus`,
        'unit.entries': `{count} Einträge`,
        'unit.px': `{value} px`,
        'unit.percent': `{value} %`,
        'field.targetMode': `Zielmodus`,
        'hint.targetMode': `Standard ist „Neuer Chat“, damit landet keine Aufgabe in einem fremden Gespräch`,
        'targetMode.new': `Neuer Chat (Standard)`,
        'targetMode.auto': `Neuester / aktivster Chat`,
        'targetMode.queue': `Beschäftigter Chat (Warteschlange)`,
        'targetMode.session': `Ein fester Chat`,
        'field.targetSession': `Ziel-Chat`,
        'hint.targetSession': `Ein fester Chat muss gewählt werden; sonst wird das Speichern blockiert`,
        'targetSession.none': `(keiner)`,
        'targetSession.offline': ` (nicht geöffnet)`,
        'err.sessionMissing.inline': `Der session-Modus hat noch keinen Chat: wähle einen unter „Ziel-Chat“, sonst wird das Speichern blockiert.`,
        'field.askPath': `Arbeitsverzeichnis`,
        'hint.askPath': `Ausgeschaltet erscheint beim Senden kein unerklärtes Pfad-Panel`,
        'check.askPath': `Vor dem Senden nach dem Arbeitsverzeichnis fragen (standardmäßig aus)`,
        'field.context': `Zusätzlicher Kontext`,
        'check.ocr': `Lokale OCR`,
        'check.windowInfo': `Fenstertext`,
        'check.attachImage': `Screenshot anhängen`,
        'keymap.dispatch': `Senden`,
        'keymap.shot': `Noch eine Aufnahme`,
        'keymap.note': `Notiz hinzufügen`,
        'keymap.cycle': `Nächstes Ziel`,
        'keymap.cycleBack': `Vorheriges Ziel`,
        'keymap.cancel': `Abbrechen`,
        'hint.keymap': `Standard: {dispatch} senden · {shot} noch eine Aufnahme · {note} Notiz · {cycle} nächstes Ziel · {cancel} abbrechen`,
        'field.language': `Sprache`,
        'field.displayName': `Anzeigename`,
        'hint.displayName': `Wird von Einstellungsseite, Navigation und Drawer-Titel gelesen`,
        'field.placeholder': `Platzhalter`,
        'hint.placeholder': `Leer = Standardtext der Sprache`,
        'placeholder.input': `Ein Satz: schau dir diesen Fehler an und behebe ihn`,
        'field.overlayHint': `Rahmen-Hinweis`,
        'hint.overlayHint': `Leer = Standardtext der Sprache`,
        'placeholder.overlay': `Bereich zum Senden einrahmen · Esc zum Abbrechen`,
        'status.pending': `Ungespeichert: {count}`,
        'status.noChanges': `Keine Änderungen`,
        'status.nothingToSend': `Nichts zu senden`,
        'status.saving': `Speichere…`,
        'status.sessionMissing': `session-Modus hat noch keinen Chat – wähle oben einen`,
        'status.needHotkey': `Mindestens einen globalen Hotkey behalten`,
        'status.saveFail': `Speichern fehlgeschlagen: {error}`,
        'status.savedOk': `Gespeichert · aktiver Hotkey {hotkey}`,
        'status.savedUnknown': `Gespeichert · Laufzeitstatus aber nicht lesbar (/state antwortet nicht)`,
        'status.savedNoReady': `Gespeichert, aber der Aufnahmehelfer startete nicht: {error}`,
        'status.helperNoReady': `der Helfer meldete nie ready`,
        'status.saved': `Gespeichert`,
        'status.warnAppend': `{text}; Hinweis des Hosts: {list}`,
        'status.droppedAppend': `{text}; der alte Host verwarf {keys} – DSH neu starten, um es anzuwenden`,
        'status.writeFailed': `Schreiben fehlgeschlagen: settings.json ist nicht beschreibbar, die Änderung lebt nur im Speicher`,
        'sep.list': `, `,
        'sep.semicolon': `; `,
        'footer.empty': `Noch keine Aufnahme`,
        'footer.last': `Zuletzt {time}`,
        'footer.lastUnknown': `Letzte Zeit unbekannt`,
        'footer.failed': `Senden fehlgeschlagen: {error}`,
        'footer.delivered': `An {title} gesendet`,
        'footer.deliveredNoTitle': `Gesendet (Chat-Titel nicht verfügbar)`,
        'footer.chars': `{count} Zeichen`,
        'footer.shots': `{count} Aufnahmen`,
        'header.title': `{name}: Klick zum Einrahmen{suffix}, Rechtsklick für Einstellungen`,
        'header.hotkeySuffix': ` (Hotkey {hotkey})`,
        'header.aria': `{name}: Bildschirm einrahmen und an diesen Chat senden`,
        'reset.ok': `Panel-Position zurückgesetzt`,
        'reset.fail': `Zurücksetzen fehlgeschlagen: {error}`,
      },
    }

    /** 语言码归一：大小写不敏感，兼容 zh-CN/zh-Hans/zh-Hant 之类的旧值。 */
    function normalizeLang(value) {
      const raw = typeof value === 'string' ? value.trim() : ''
      if (raw === '') return ''
      const lower = raw.toLowerCase()
      for (const lang of I18N_LANGS) {
        if (lang.toLowerCase() === lower) return lang
      }
      if (lower === 'zh-cn' || lower === 'zh-hans' || lower === 'zh-sg') return 'zh'
      if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-hant') return 'zh-TW'
      if (lower.indexOf('zh') === 0) return 'zh'
      if (lower.indexOf('ja') === 0) return 'ja'
      if (lower.indexOf('ko') === 0) return 'ko'
      if (lower.indexOf('es') === 0) return 'es'
      if (lower.indexOf('fr') === 0) return 'fr'
      if (lower.indexOf('de') === 0) return 'de'
      if (lower.indexOf('en') === 0) return 'en'
      return ''
    }

    /** 当前语言：认不出来就回退 en（词典缺词时再回退 zh）。 */
    function resolveLang(value) {
      const code = normalizeLang(value)
      return code === '' ? 'en' : code
    }

    /** `{name}` 占位替换（split/join，避免正则转义问题）。 */
    function formatText(text, vars) {
      let out = String(text)
      for (const key of Object.keys(vars)) {
        const value = vars[key]
        out = out.split(`{${key}}`).join(value === null || value === undefined ? '' : String(value))
      }
      return out
    }

    /** 绑定一种语言的 t()：当前语言 → en → zh → 原样返回 key。 */
    function makeT(lang) {
      const primary = I18N[resolveLang(lang)]
      return function t(key, vars) {
        let text = primary !== undefined ? primary[key] : undefined
        if (typeof text !== 'string') text = I18N.en[key]
        if (typeof text !== 'string') text = I18N.zh[key]
        if (typeof text !== 'string') text = key
        return vars !== null && vars !== undefined ? formatText(text, vars) : text
      }
    }

    /** 组件单独渲染（自测）时的兜底翻译器。 */
    const DEFAULT_T = makeT('zh')

    /** 显示名：用户改过就用用户的；没改过就用当前语言的品牌名。 */
    function displayLabel(settings, t) {
      const raw = settings !== null && settings !== undefined && typeof settings.displayName === 'string'
        ? settings.displayName.trim()
        : ''
      if (raw === '' || raw === NAME_FALLBACK) return t('brand.name')
      return raw
    }


    /** 目标模式：new 是宿主默认值，缺这个选项时 select 会渲染成空白（P0）。 */
    const TARGET_MODES = ['new', 'auto', 'queue', 'session']
    /** 目标模式的中文标签已经搬到 I18N 的 targetMode.* 键。 */

    /** 面板内键位：顺序固定，标签走 I18N 的 keymap.* 键（与宿主 keymap 契约一致）。 */
    const KEYMAP_KEYS = ['dispatch', 'shot', 'note', 'cycle', 'cycleBack', 'cancel']
    const KEYMAP_DEFAULTS = {
      dispatch: 'Enter',
      shot: 'Ctrl+T',
      note: 'Ctrl+A',
      cycle: 'Tab',
      cycleBack: 'Shift+Tab',
      cancel: 'Esc',
    }

    /** 全局热键主键白名单：宿主校验是 `[A-Z0-9]` 或 `F1..F24`。 */
    const HOTKEY_MAIN_RE = /^(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4]))$/

    const DEFAULTS = {
      displayName: NAME_FALLBACK,
      language: 'zh',
      hotkeys: ['Alt+Shift+B'],
      hotkey: 'Alt+Shift+B',
      accent: '#ff4d4f',
      dim: 0.45,
      overlayHint: '',
      inputPlaceholder: '',
      panelOpacity: 0.96,
      panelWidth: 660,
      panelOffsetY: 12,
      panelMemory: true,
      inputHistory: 10,
      targetMode: 'new',
      targetSessionId: '',
      askPath: false,
      ocr: true,
      windowInfo: true,
      windowInfoLimit: 2000,
      attachImage: true,
      outDir: '',
      cwd: '',
      keymap: { ...KEYMAP_DEFAULTS },
    }

    /* ------------------------------------------------- 键位规范化（录制器） */

    /** e.code → 主键（字母/数字/F1-F24 之外的部分键）。 */
    const CODE_MAP = {
      Escape: 'Esc',
      Enter: 'Enter',
      NumpadEnter: 'Enter',
      Tab: 'Tab',
      Space: 'Space',
      Backspace: 'Backspace',
      ArrowUp: 'Up',
      ArrowDown: 'Down',
      ArrowLeft: 'Left',
      ArrowRight: 'Right',
    }

    /** e.key 兜底映射（没有 e.code 的环境/合成事件）。 */
    const KEY_MAP = {
      Escape: 'Esc',
      Esc: 'Esc',
      Enter: 'Enter',
      Tab: 'Tab',
      ' ': 'Space',
      Spacebar: 'Space',
      Backspace: 'Backspace',
      ArrowUp: 'Up',
      ArrowDown: 'Down',
      ArrowLeft: 'Left',
      ArrowRight: 'Right',
    }

    function has(dict, key) {
      return Object.prototype.hasOwnProperty.call(dict, key)
    }

    /** 从事件里取出主键名；'' 表示只按了修饰键或是不认识的键。 */
    function mainKeyOf(event) {
      const e = event ?? {}
      const code = typeof e.code === 'string' ? e.code : ''
      if (/^Key[A-Z]$/.test(code)) return code.slice(3)
      if (/^Digit[0-9]$/.test(code)) return code.slice(5)
      if (/^Numpad[0-9]$/.test(code)) return code.slice(6)
      if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(code)) return code
      if (has(CODE_MAP, code)) return CODE_MAP[code]
      const key = typeof e.key === 'string' ? e.key : ''
      if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase()
      if (/^[0-9]$/.test(key)) return key
      if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(key)) return key
      if (has(KEY_MAP, key)) return KEY_MAP[key]
      return ''
    }

    /**
     * 把键盘事件规范化成 `Ctrl+Alt+K` 形式。
     * 修饰键顺序固定 Ctrl → Alt → Shift → Win；主键来自 e.code。
     * 纯修饰键返回 { modifierOnly: true, combo: '' }（不落地）。
     */
    function normalizeKey(event) {
      const e = event ?? {}
      const modifiers = []
      if (e.ctrlKey === true) modifiers.push('Ctrl')
      if (e.altKey === true) modifiers.push('Alt')
      if (e.shiftKey === true) modifiers.push('Shift')
      if (e.metaKey === true) modifiers.push('Win')
      const main = mainKeyOf(e)
      return {
        main,
        modifiers,
        modifierOnly: main === '' && modifiers.length > 0,
        combo: main === '' ? '' : modifiers.concat([main]).join('+'),
      }
    }

    /* -------------------------------------------------------------- 样式 */

    const CSS = `
.db-root{position:fixed;inset:0;z-index:30;display:grid;place-items:center;padding:24px;
  background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.5));pointer-events:auto;
  font:13px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  color:var(--dsw-alias-label-primary,#e9edf5)}
.db-card{width:min(780px,calc(100vw - 32px));max-height:calc(100vh - 64px);overflow:auto;box-sizing:border-box;
  background:var(--dsw-alias-bg-layer-1,#16171d);color:var(--dsw-alias-label-primary,#e9edf5);
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:16px;
  box-shadow:0 28px 72px rgba(0,0,0,.42);padding:18px 20px 14px}
.db-card:focus{outline:none}
.db-card.db-embedded{position:static;width:auto;max-height:none;box-shadow:none;border-radius:12px;
  margin:10px 0;padding:16px 14px 12px}
.db-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.db-dot{width:9px;height:9px;flex:0 0 auto;border-radius:50%;
  background:var(--dsw-alias-state-error-primary,#ff5c5c);box-shadow:0 0 0 3px transparent}
.db-dot[data-ready="1"]{background:var(--dsw-alias-state-success-primary,#38d17a)}
.db-title{font-size:14.5px;font-weight:600;letter-spacing:.2px}
.db-en{font-size:11px;font-weight:600;letter-spacing:.4px;color:var(--dsw-alias-label-tertiary,#8b93a7);
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:5px;padding:0 5px}
.db-sub{margin-left:auto;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8b93a7)}
.db-desc{margin:6px 0 12px;font-size:11.8px;color:var(--dsw-alias-label-secondary,#a7aec1)}
.db-x{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:transparent;
  color:var(--dsw-alias-label-secondary,#a7aec1);width:26px;height:26px;border-radius:8px;cursor:pointer;
  font:inherit;line-height:1}
.db-x:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}
.db-sec{margin:14px 0 0;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.06))}
.db-sec:first-of-type{padding-top:0;border-top:0}
.db-sec-title{margin:0 0 10px;font-size:12px;font-weight:600;letter-spacing:.4px;
  color:var(--dsw-alias-label-secondary,#a7aec1)}
.db-grid{display:grid;grid-template-columns:150px minmax(0,1fr);gap:10px 12px;align-items:center}
.db-label{font-size:12px;color:var(--dsw-alias-label-secondary,#a7aec1)}
.db-label label{cursor:pointer}
.db-hint{grid-column:2;margin-top:-6px;font-size:11px;color:var(--dsw-alias-label-caption,#78809a)}
.db-input,.db-select{width:100%;box-sizing:border-box;font:inherit;padding:6px 9px;border-radius:8px;
  background:var(--dsw-alias-bg-layer-2,#1d1f27);color:var(--dsw-alias-label-primary,#e9edf5);
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));outline:none}
.db-input:focus,.db-select:focus{border-color:var(--db-accent,#ff4d4f);
  box-shadow:0 0 0 1px var(--db-accent,#ff4d4f)}
.db-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.db-range{flex:1 1 140px;min-width:120px;width:100%;accent-color:var(--db-accent,#ff4d4f)}
.db-num{flex:0 0 auto;min-width:52px;text-align:right;font-size:11.5px;font-variant-numeric:tabular-nums;
  color:var(--dsw-alias-label-tertiary,#8b93a7)}
.db-hint-inline{font-size:11px;color:var(--dsw-alias-label-caption,#78809a)}
.db-color{width:46px;height:28px;padding:0;border-radius:8px;cursor:pointer;background:transparent;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12))}
.db-color:focus-visible{outline:2px solid var(--db-accent,#ff4d4f);outline-offset:1px}
.db-accent-dot{display:inline-block;width:6px;height:6px;flex:0 0 auto;border-radius:50%;
  vertical-align:middle;margin-right:6px;background:var(--db-accent,#ff4d4f)}
.db-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;
  color:var(--dsw-alias-label-secondary,#a7aec1);cursor:pointer}
.db-check input{accent-color:var(--db-accent,#ff4d4f)}
.db-recwrap{flex:1 1 220px;min-width:0}
.db-rec{display:flex;align-items:center;gap:4px;flex-wrap:wrap;width:100%;box-sizing:border-box;
  min-height:32px;padding:4px 8px;border-radius:8px;cursor:text;text-align:left;font:inherit;
  background:var(--dsw-alias-bg-layer-2,#1d1f27);color:var(--dsw-alias-label-primary,#e9edf5);
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));outline:none}
.db-rec[data-recording="1"]{border-color:var(--db-accent,#ff4d4f);
  box-shadow:0 0 0 1px var(--db-accent,#ff4d4f)}
.db-rec:focus-visible{outline:2px solid var(--db-accent,#ff4d4f);outline-offset:1px}
.db-chip{display:inline-flex;align-items:center;justify-content:center;min-width:22px;padding:1px 7px;
  border-radius:6px;font-size:11.5px;font-weight:600;letter-spacing:.2px;
  background:var(--dsw-alias-bg-layer-3,#24262f);color:var(--dsw-alias-label-primary,#e9edf5);
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12))}
.db-plus{font-size:10.5px;color:var(--dsw-alias-label-caption,#78809a)}
.db-placeholder{font-size:11.5px;font-style:italic;color:var(--dsw-alias-label-caption,#78809a)}
.db-recording{font-size:11.5px;color:var(--db-accent,#ff4d4f)}
.db-rec-hint{margin:4px 0 0;font-size:11px;color:var(--dsw-alias-label-caption,#78809a)}
.db-mini{border:0;background:transparent;color:var(--dsw-alias-label-tertiary,#8b93a7);cursor:pointer;
  font:inherit;font-size:11.5px;padding:3px 7px;border-radius:6px}
.db-mini:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08));
  color:var(--dsw-alias-label-primary,#e9edf5)}
.db-mini:disabled{opacity:.4;cursor:default}
.db-btn{border:0;border-radius:9px;padding:7px 15px;font:inherit;font-weight:600;cursor:pointer;
  color:var(--dsw-alias-label-primary-foreground,#fff);background:var(--db-accent,#ff4d4f)}
.db-btn:hover{filter:brightness(1.08)}
.db-btn.ghost{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08));font-weight:500;
  color:var(--dsw-alias-label-primary,#e9edf5);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12))}
.db-btn:disabled{opacity:.5;cursor:default;filter:none}
.db-btn:focus-visible{outline:2px solid var(--db-accent,#ff4d4f);outline-offset:2px}
.db-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 0}
.db-toolbar .db-status{margin:0 0 0 auto}
.db-live{margin:8px 0 0;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8b93a7)}
.db-live b{color:var(--dsw-alias-label-primary,#e9edf5);font-weight:600}
.db-status{margin-right:auto;align-self:center;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8b93a7)}
.db-status.ok{color:var(--dsw-alias-state-success-primary,#38d17a)}
.db-status.err{color:var(--dsw-alias-state-error-primary,#ff5c5c)}
.db-status.warn{color:var(--dsw-alias-state-warn-label,#f0a13a)}
.db-warn{margin:8px 0 0;padding:7px 10px;border-radius:8px;font-size:11.5px;line-height:1.5;
  border:1px solid var(--dsw-alias-state-warn-secondary,rgba(240,161,58,.45));
  background:var(--dsw-alias-state-warn-tertiary,rgba(240,161,58,.14));
  color:var(--dsw-alias-state-warn-label,#f0a13a)}
.db-err{margin:8px 0 0;padding:7px 10px;border-radius:8px;font-size:11.5px;line-height:1.5;
  border:1px solid var(--dsw-alias-state-error-secondary,rgba(255,92,92,.45));
  background:var(--dsw-alias-interactive-bg-hover-danger,rgba(255,92,92,.14));
  color:var(--dsw-alias-state-error-primary,#ff5c5c)}
.db-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:16px 0 0;
  padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.06))}
.db-footline{margin:10px 0 0;font-size:11px;color:var(--dsw-alias-label-caption,#78809a)}
/* 会话头部的紧凑入口：28×28 图标按钮，和宿主的 “更多” 按钮同高 */
.db-headbtn{display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;
  background:transparent;color:var(--dsw-alias-label-secondary,#aeb6c8);cursor:pointer;line-height:1}
.db-headbtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e9edf5)}
.db-headbtn:focus-visible{outline:2px solid var(--db-accent,#ff4d4f);outline-offset:1px}
.db-headbtn[data-ready="0"]{opacity:.55}
.db-headbtn[aria-busy="true"]{opacity:.6}
.db-tabbtn{display:grid;place-items:center;width:32px;height:32px;border-radius:9px;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:transparent;
  color:var(--dsw-alias-label-primary,#e9edf5);font:inherit;font-size:15px;line-height:1}
.db-tabbtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}
.db-tabbtn[data-ready="0"]{opacity:.6}
.db-plugin-card{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));
  background:var(--dsw-alias-bg-layer-2,#1d1f27)}
.db-plugin-emoji{font-size:18px;line-height:1}
.db-plugin-main{flex:1;min-width:0}
.db-plugin-title{font-size:13.5px;font-weight:600}
.db-plugin-desc{margin-top:2px;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b93a7)}
@media (max-width:520px){
  .db-root{padding:8px}
  .db-card{width:calc(100vw - 16px);max-height:calc(100vh - 16px);padding:14px 12px 10px}
  .db-grid{grid-template-columns:1fr;gap:6px}
  .db-hint{grid-column:1}
  .db-sub{margin-left:0;width:100%}
  .db-num{min-width:44px}
}
`

    function injectCss() {
      if (typeof document === 'undefined' || document === null) return
      if (document.getElementById(CSS_ID)) return
      const style = document.createElement('style')
      style.id = CSS_ID
      style.setAttribute('data-plugin', PLUGIN_ID)
      style.textContent = CSS
      document.head.appendChild(style)
    }

    /* ---------------------------------------------------------- 值处理 */

    function clampNumber(value, min, max, fallback) {
      const num = Number(value)
      if (!Number.isFinite(num)) return fallback
      return Math.min(max, Math.max(min, num))
    }

    function normalizeHotkeyList(rawHotkeys, legacy) {
      if (Array.isArray(rawHotkeys)) {
        const cleaned = rawHotkeys
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .slice(0, MAX_HOTKEYS)
        // host 返回空数组时留一行空录制器，让用户能直接录一个
        return cleaned.length > 0 ? cleaned : ['']
      }
      const single = typeof legacy === 'string' && legacy.trim() !== '' ? [legacy.trim()] : DEFAULTS.hotkeys.slice()
      return single
    }

    /**
     * 把宿主 settings 收敛成 UI 能直接渲染的形状：
     * 数组/对象补默认值，数字 clamp，枚举兜底（保证 select 永远有选中项）。
     */
    function mergeSettings(raw) {
      const input = raw !== null && raw !== undefined && typeof raw === 'object' ? raw : {}
      const merged = { ...DEFAULTS, ...input }
      merged.hotkeys = normalizeHotkeyList(input.hotkeys, input.hotkey)
      merged.hotkey = merged.hotkeys[0] !== undefined ? merged.hotkeys[0] : ''
      merged.keymap = { ...KEYMAP_DEFAULTS }
      const rawKeymap = input.keymap !== null && input.keymap !== undefined && typeof input.keymap === 'object' ? input.keymap : {}
      for (const key of KEYMAP_KEYS) {
        const value = rawKeymap[key]
        if (typeof value === 'string' && value.trim() !== '') merged.keymap[key] = value.trim()
      }
      merged.targetMode = TARGET_MODES.indexOf(merged.targetMode) >= 0 ? merged.targetMode : DEFAULTS.targetMode
      merged.targetSessionId = typeof merged.targetSessionId === 'string' ? merged.targetSessionId : ''
      merged.language = resolveLang(merged.language)
      merged.displayName = displayNameOf(input)
      merged.overlayHint = typeof merged.overlayHint === 'string' ? merged.overlayHint : ''
      merged.inputPlaceholder = typeof merged.inputPlaceholder === 'string' ? merged.inputPlaceholder : ''
      merged.panelOpacity = clampNumber(merged.panelOpacity, 0.55, 1, DEFAULTS.panelOpacity)
      merged.panelWidth = clampNumber(merged.panelWidth, 560, 900, DEFAULTS.panelWidth)
      merged.panelOffsetY = clampNumber(merged.panelOffsetY, 0, 80, DEFAULTS.panelOffsetY)
      merged.inputHistory = Math.round(clampNumber(merged.inputHistory, 0, 20, DEFAULTS.inputHistory))
      merged.windowInfoLimit = Math.round(clampNumber(merged.windowInfoLimit, 200, 6000, DEFAULTS.windowInfoLimit))
      merged.dim = clampNumber(merged.dim, 0, 0.85, DEFAULTS.dim)
      merged.panelMemory = merged.panelMemory !== false && merged.panelMemory !== 'false'
      merged.askPath = merged.askPath === true || merged.askPath === 'true'
      merged.ocr = merged.ocr !== false && merged.ocr !== 'false'
      merged.windowInfo = merged.windowInfo !== false && merged.windowInfo !== 'false'
      merged.attachImage = merged.attachImage !== false && merged.attachImage !== 'false'
      return merged
    }

    function displayNameOf(raw) {
      const value = raw !== null && raw !== undefined && typeof raw.displayName === 'string' ? raw.displayName.trim() : ''
      return value === '' ? NAME_FALLBACK : value
    }

    /** 导航 label 的 thunk 从这里读名字（显示名优先 settings.displayName，否则用当前语言的品牌名）。 */
    const NAME_CACHE = { label: NAME_FALLBACK }

    /** 记住「当前该显示的名字」；语言跟随已保存的 settings。 */
    function rememberName(settings) {
      const language = settings !== null && settings !== undefined ? settings.language : DEFAULTS.language
      NAME_CACHE.label = displayLabel(settings, makeT(language))
      return NAME_CACHE.label
    }

    /* 副标题走 t('card.subtitle')，不再按语言写死两份。 */

    /* ------------------------------------------------------------ 网络 */

    async function getJson(url, init) {
      const options = { cache: 'no-store', ...(init !== null && init !== undefined ? init : {}) }
      const res = await fetch(url, options)
      if (res === null || res === undefined) throw new Error(ERR_PREFIX + 'err.noResponse')
      if (res.ok === false) throw new Error(`HTTP ${res.status}`)
      const text = await res.text()
      if (text === '') return {}
      try {
        return JSON.parse(text)
      } catch {
        throw new Error(ERR_PREFIX + 'err.badJson')
      }
    }

    function postJson(url, body) {
      return getJson(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body !== null && body !== undefined ? body : {}),
      })
    }

    function sleep(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms))
    }

    /** 等宿主把抓屏助手拉起来；最多 POLL_TIMEOUT 毫秒，返回最后一次 /state。 */
    async function waitForReady(expectRestart) {
      let last = null
      try { last = await getJson(`${API}/state`) } catch { last = null }
      if (expectRestart !== true) return last
      const deadline = Date.now() + POLL_TIMEOUT
      while (Date.now() < deadline) {
        if (last !== null && last.ready === true) return last
        await sleep(POLL_INTERVAL)
        try { last = await getJson(`${API}/state`) } catch { /* 保留上一次结果 */ }
      }
      return last
    }

    /** 内部错误文案：`db:` 前缀是 i18n key，按当前语言翻译；其余原文透出。 */
    function errorText(value, t) {
      const text = value === null || value === undefined ? '' : String(value)
      if (text.indexOf(ERR_PREFIX) === 0) return t(text.slice(ERR_PREFIX.length))
      return text
    }

    /** 宿主半区还是旧版时，动作按钮会拿到 404/405/415 —— 翻译成一句能照做的提示。 */
    function actionError(error, t) {
      const message = String(error?.message ?? error)
      if (/HTTP 40[459]/.test(message)) {
        return { stale: true, text: t('warn.staleAction') }
      }
      return { stale: false, text: errorText(message, t) }
    }

    /**
     * 唯一的数据钩子：GET /settings + /state。
     * 两个路由都失败时回退默认值并记 error（不让渲染整块崩掉）。
     * `initial` 给了就完全用快照渲染、不发请求（离线自测/预览用）。
     */
    function useSettings(initial) {
      const seeded = initial !== null && initial !== undefined && typeof initial === 'object'
      const [data, setData] = React.useState(() => {
        if (seeded) {
          return {
            loading: false,
            settings: mergeSettings(initial.settings),
            targets: Array.isArray(initial.targets) ? initial.targets : [],
            warnings: Array.isArray(initial.warnings) ? initial.warnings : [],
            live: initial.live ?? null,
            error: '',
            stale: initial.stale === true,
          }
        }
        return { loading: true, settings: mergeSettings(null), targets: [], warnings: [], live: null, error: '', stale: false }
      })

      const load = React.useCallback(async () => {
        if (seeded) return null
        let settingsBody = null
        let stateBody = null
        try { settingsBody = await getJson(`${API}/settings`) } catch { settingsBody = null }
        try { stateBody = await getJson(`${API}/state`) } catch { stateBody = null }
        if (settingsBody === null && stateBody === null) {
          const fallback = mergeSettings(null)
          rememberName(fallback)
          setData({
            loading: false,
            settings: fallback,
            targets: [],
            warnings: [],
            live: null,
            error: `${ERR_PREFIX}warn.readFailed`,
            stale: false,
          })
          return null
        }
        const settingsSource = settingsBody !== null && settingsBody.settings !== undefined
          ? settingsBody.settings
          : (stateBody !== null ? stateBody.settings : null)
        const settings = mergeSettings(settingsSource)
        rememberName(settings)
        const targets = Array.isArray(settingsBody?.targets)
          ? settingsBody.targets
          : (Array.isArray(stateBody?.targets) ? stateBody.targets : [])
        const warnings = []
        if (Array.isArray(settingsBody?.warnings)) warnings.push(...settingsBody.warnings)
        if (Array.isArray(stateBody?.warnings)) warnings.push(...stateBody.warnings)
        if (settingsBody === null) warnings.push(`${ERR_PREFIX}warn.settingsOnly`)
        // 新宿主 GET /settings 会带 defaults；旧宿主没有 → 说明进程还是升级前的
        const stale = settingsBody !== null && settingsBody.defaults === undefined
        const next = { loading: false, settings, targets, warnings, live: stateBody ?? null, error: '', stale }
        setData(next)
        return next
      }, [seeded])

      React.useEffect(() => { void load() }, [load])
      return [data, setData, load]
    }

    /**
     * 侧栏 🎯 / 插件页卡片用的轻量快照：只打一次 GET /state
     * （契约里 /state 已经带 settings 与 targets），不拉 /settings。
     */
    function useStateSummary() {
      const [data, setData] = React.useState({ loading: true, settings: mergeSettings(null), live: null, stale: false })
      const load = React.useCallback(async () => {
        try {
          const body = await getJson(`${API}/state`)
          const settings = mergeSettings(body !== null && body !== undefined ? body.settings : null)
          rememberName(settings)
          // 旧宿主 /state 没有 hotkeys / panel / restarts 字段
          const stale = body !== null && body !== undefined
            && body.hotkeys === undefined && body.panel === undefined && body.restarts === undefined
          setData({ loading: false, settings, live: body ?? null, stale })
        } catch {
          setData({ loading: false, settings: mergeSettings(null), live: null, stale: false })
        }
      }, [])
      React.useEffect(() => { void load() }, [load])
      return data
    }

    /* ------------------------------------------------------ 展示型小组件 */

    let UID_SEQ = 0

    /** 每个实例一个稳定的 DOM id（label/input 关联、aria-describedby 用）。 */
    function useUid(prefix) {
      const ref = React.useRef(null)
      if (ref.current === null) {
        UID_SEQ += 1
        ref.current = `${prefix}${UID_SEQ}`
      }
      return ref.current
    }

    function Field(props) {
      const label = props.htmlFor
        ? h('label', { htmlFor: props.htmlFor }, props.label)
        : props.label
      return h(React.Fragment, null,
        h('div', { className: 'db-label' }, label),
        props.children,
        props.hint ? h('div', { className: 'db-hint', id: props.hintId }, props.hint) : null)
    }

    /** 录制态计数：>0 时抽屉的 Esc 让位给录制器（Esc = 退出录制）。 */
    const RECORDING = { count: 0 }

    /**
     * 键位录制器：按钮获得焦点/被点击即进入录制态，按键规范化后回填 chip。
     * Backspace 清空、Esc 退出录制、纯修饰键不落地、纯字母数字要求加修饰键。
     */
    function KeyRecorder(props) {
      const { value, mode, onChange, label } = props
      const t = props.t !== undefined && props.t !== null ? props.t : DEFAULT_T
      const hotkeyMode = mode === 'hotkey'
      const [recording, setRecording] = React.useState(false)
      const [hint, setHint] = React.useState('')
      const activeRef = React.useRef(false)
      const hintId = useUid('db-rec-hint-')

      const begin = () => {
        if (activeRef.current) return
        activeRef.current = true
        RECORDING.count += 1
        setHint(t('rec.hint.start'))
        setRecording(true)
      }

      const end = (nextHint) => {
        if (activeRef.current) {
          activeRef.current = false
          RECORDING.count = Math.max(0, RECORDING.count - 1)
        }
        setRecording(false)
        if (nextHint !== undefined) setHint(nextHint)
      }

      React.useEffect(() => () => {
        // 卸载时归还计数，避免抽屉一直以为有录制器活着
        if (activeRef.current) {
          activeRef.current = false
          RECORDING.count = Math.max(0, RECORDING.count - 1)
        }
      }, [])

      const onKeyDown = (event) => {
        if (!activeRef.current) return
        // 录制态：吞掉一切按键，别让它触发浏览器 / DSH 自己的快捷键
        event.preventDefault()
        event.stopPropagation()
        event.nativeEvent?.stopImmediatePropagation?.()

        const parsed = normalizeKey(event)
        if (parsed.main === 'Esc' && parsed.modifiers.length === 0) {
          end('')
          return
        }
        if (parsed.main === 'Backspace' && parsed.modifiers.length === 0) {
          onChange('')
          end(t('rec.hint.cleared'))
          return
        }
        if (parsed.modifierOnly) {
          setHint(t('rec.hint.modifierOnly'))
          return
        }
        if (parsed.combo === '') {
          setHint(t('rec.hint.unknown'))
          return
        }
        if (hotkeyMode && !HOTKEY_MAIN_RE.test(parsed.main)) {
          setHint(t('rec.hint.hotkeyMain'))
          return
        }
        if (parsed.modifiers.length === 0 && /^[A-Z0-9]$/.test(parsed.main)) {
          setHint(t('rec.hint.needModifier'))
          return
        }
        onChange(parsed.combo)
        end('')
      }

      const chips = []
      const text = typeof value === 'string' ? value.trim() : ''
      if (text !== '') {
        const parts = text.split('+')
        parts.forEach((part, index) => {
          if (index > 0) chips.push(h('span', { key: `plus-${index}`, className: 'db-plus' }, '+'))
          chips.push(h('span', { key: `chip-${index}`, className: 'db-chip' }, part))
        })
      }

      return h('div', { className: 'db-recwrap' },
        h('button', {
          type: 'button',
          className: 'db-rec',
          'data-recording': recording ? '1' : '0',
          'aria-label': t('rec.aria', { label: label || t('rec.label.fallback'), value: text === '' ? t('rec.ariaEmpty') : text }),
          'aria-describedby': hintId,
          title: recording ? t('rec.titleRecording') : t('rec.title'),
          onFocus: begin,
          onClick: begin,
          onBlur: () => end(),
          onKeyDown,
        },
          recording ? h('span', { className: 'db-recording' }, t('rec.recording')) : null,
          recording ? null : (text === ''
            ? h('span', { className: 'db-placeholder' }, t('rec.placeholder'))
            : chips)),
        hint ? h('div', { className: 'db-rec-hint', id: hintId, role: 'status', 'aria-live': 'polite' }, hint) : null)
    }

    function formatClock(iso) {
      if (typeof iso !== 'string' || iso === '') return ''
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      const hh = String(date.getHours()).padStart(2, '0')
      const mm = String(date.getMinutes()).padStart(2, '0')
      return `${hh}:${mm}`
    }

    /** 实际生效热键：优先 /state.hotkeys，退化到 /state.hotkey，再退化到本地草稿。 */
    function actualHotkeyText(live, fallback) {
      if (live !== null && live !== undefined) {
        const list = Array.isArray(live.hotkeys) ? live.hotkeys.filter((item) => typeof item === 'string' && item !== '') : []
        if (list.length > 0) return list.join(' / ')
        if (typeof live.hotkey === 'string' && live.hotkey !== '') return live.hotkey
      }
      return typeof fallback === 'string' ? fallback : ''
    }

    /**
     * 只把 dirty 里的字段拼成 POST body；热键字段额外镜像 `hotkey = hotkeys[0]`（宿主兼容用）。
     * 纯函数，便于离线自测「只发变更字段」。
     */
    function buildPatch(settings, dirtyKeys, hotkeys) {
      const payload = {}
      const list = Array.isArray(dirtyKeys) ? dirtyKeys : []
      const hotkeysDirty = list.indexOf('hotkeys') >= 0 || list.indexOf('hotkey') >= 0
      for (const key of list) {
        if (key === 'hotkeys' || key === 'hotkey') continue
        payload[key] = settings[key]
      }
      if (hotkeysDirty) {
        payload.hotkeys = hotkeys
        payload.hotkey = hotkeys[0]
      }
      return payload
    }

    function lastBountyLine(live, t) {
      const last = live !== null && live !== undefined ? live.lastBounty : null
      if (last === null || last === undefined) return t('footer.empty')
      const parts = []
      const clock = formatClock(last.at)
      parts.push(clock === '' ? t('footer.lastUnknown') : t('footer.last', { time: clock }))
      if (last.error) parts.push(t('footer.failed', { error: last.error }))
      else if (last.deliveredTitle) parts.push(t('footer.delivered', { title: last.deliveredTitle }))
      else if (last.deliveredTo) parts.push(t('footer.deliveredNoTitle'))
      if (Number(last.promptChars) > 0) parts.push(t('footer.chars', { count: Number(last.promptChars) }))
      const shots = Array.isArray(last.shots) ? last.shots.length : 0
      if (shots > 1) parts.push(t('footer.shots', { count: shots }))
      return parts.join(' · ')
    }

    /* -------------------------------------------------------------- 抽屉 */

    /** 极简总线：侧栏 🎯 / 插件卡片都能打开同一个 shell.overlay 抽屉。 */
    const drawerBus = {
      listeners: new Set(),
      attach(fn) {
        this.listeners.add(fn)
        return () => { this.listeners.delete(fn) }
      },
      open(trigger) {
        this.listeners.forEach((fn) => {
          try { fn(trigger ?? null) } catch { /* 单个订阅失败不影响其它 */ }
        })
      },
    }

    function Drawer(props) {
      const { onClose, initial } = props
      const titleId = useUid('db-drawer-title-')
      const panelRef = React.useRef(null)
      const closeRef = React.useRef(onClose)
      React.useEffect(() => { closeRef.current = onClose })
      React.useEffect(() => { injectCss() }, [])

      // 只在挂载时跑一次：给面板焦点、装 Esc 捕获阶段监听、锁 body 滚动。
      // 依赖写空数组，否则父组件每渲染一次就会重设焦点（用户正在输入时会被抢走）。
      React.useEffect(() => {
        const panel = panelRef.current
        if (panel !== null && panel !== undefined && typeof panel.focus === 'function') {
          try { panel.focus() } catch { /* 焦点给不上也无所谓 */ }
        }
        // 捕获阶段监听：先于 DSH 自己的 Esc 处理，避免关抽屉顺带触发别的东西
        const onKey = (event) => {
          if (event === null || event === undefined || event.key !== 'Escape') return
          if (RECORDING.count > 0) return // 录制器自己收 Esc（退出录制）
          event.preventDefault()
          event.stopPropagation()
          if (typeof closeRef.current === 'function') closeRef.current()
        }
        document.addEventListener('keydown', onKey, true)
        const body = document.body
        const previousOverflow = body !== null && body !== undefined ? body.style.overflow : ''
        if (body !== null && body !== undefined) body.style.overflow = 'hidden'
        return () => {
          document.removeEventListener('keydown', onKey, true)
          if (body !== null && body !== undefined) body.style.overflow = previousOverflow
        }
      }, [])

      return h('div', {
        className: 'db-root',
        'data-plugin': PLUGIN_ID,
        onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() },
      }, h('div', {
        className: 'db-card db-drawer',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId,
        tabIndex: -1,
        ref: panelRef,
        style: { pointerEvents: 'auto' },
      }, h(SettingsBody, { onClose, titleId, initial })))
    }

    /** shell.overlay 里的常驻宿主：只负责开关抽屉与焦点回还。 */
    function OverlayHost() {
      React.useEffect(() => { injectCss() }, [])
      const [open, setOpen] = React.useState(false)
      const returnFocusRef = React.useRef(null)

      React.useEffect(() => drawerBus.attach((trigger) => {
        returnFocusRef.current = trigger ?? null
        setOpen(true)
      }), [])

      if (!open) return null
      const close = () => {
        setOpen(false)
        const trigger = returnFocusRef.current
        returnFocusRef.current = null
        if (trigger !== null && trigger !== undefined && typeof trigger.focus === 'function') {
          try { trigger.focus() } catch { /* ignore */ }
        }
      }
      return h(Drawer, { onClose: close })
    }

    /* -------------------------------------------------------------- 主体 */

    function SettingsBody(props) {
      const { embedded, onClose, initial, titleId } = props
      const [data, , reload] = useSettings(initial)
      const [draft, setDraft] = React.useState(null)
      const [dirty, setDirty] = React.useState({})
      const [status, setStatus] = React.useState({ text: '', cls: '' })
      const [busy, setBusy] = React.useState('')
      const [probe, setProbe] = React.useState(null)
      const [captureResult, setCaptureResult] = React.useState(null)
      const [resetResult, setResetResult] = React.useState(null)
      const [staleHit, setStaleHit] = React.useState(false)

      const serverSettings = data.settings
      const serverNormalized = React.useMemo(() => mergeSettings(serverSettings), [serverSettings])
      const s = draft !== null ? draft : serverNormalized
      // 语言只跟 draft 走：改下拉立刻重新渲染，保存才写盘
      const t = React.useMemo(() => makeT(s.language), [s.language])

      React.useEffect(() => {
        rememberName(serverNormalized)
        setDraft(serverNormalized)
        setDirty({})
      }, [serverNormalized])

      /** 与宿主值不同才进 dirty 集合：只 POST 真的变了的字段。 */
      const markDirty = (updates) => {
        setDirty((prev) => {
          const next = { ...prev }
          for (const key of Object.keys(updates)) {
            const same = JSON.stringify(updates[key] ?? null) === JSON.stringify(serverNormalized[key] ?? null)
            if (same) delete next[key]
            else next[key] = true
          }
          return next
        })
      }

      const clearSoftStatus = () => setStatus((prev) => (prev.cls === 'err' || prev.cls === 'warn' ? { text: '', cls: '' } : prev))

      const setValue = (key, value) => {
        const base = draft !== null ? draft : serverNormalized
        setDraft({ ...base, [key]: value })
        markDirty({ [key]: value })
        clearSoftStatus()
      }

      const numberHandler = (key, min, max) => (event) => {
        setValue(key, clampNumber(event.target.value, min, max, DEFAULTS[key]))
      }

      const checkHandler = (key) => (event) => setValue(key, event.target.checked === true)

      const hotkeys = Array.isArray(s.hotkeys) && s.hotkeys.length > 0 ? s.hotkeys : ['']

      const commitHotkeys = (next) => {
        const base = draft !== null ? draft : serverNormalized
        setDraft({ ...base, hotkeys: next, hotkey: next[0] ?? '' })
        markDirty({ hotkeys: next, hotkey: next[0] ?? '' })
        clearSoftStatus()
      }

      const setHotkeyAt = (index, value) => {
        const next = hotkeys.slice()
        next[index] = value
        commitHotkeys(next)
      }

      const addHotkey = () => {
        if (hotkeys.length >= MAX_HOTKEYS) return
        commitHotkeys(hotkeys.concat(['']))
      }

      const removeHotkey = (index) => {
        if (hotkeys.length <= 1) return
        commitHotkeys(hotkeys.filter((_item, i) => i !== index))
      }

      const setKeymap = (key, value) => {
        const base = draft !== null ? draft : serverNormalized
        const nextKeymap = { ...base.keymap, [key]: value }
        setDraft({ ...base, keymap: nextKeymap })
        markDirty({ keymap: nextKeymap })
        clearSoftStatus()
      }

      const live = data.live
      const ready = live !== null && live !== undefined && live.ready === true
      const stale = data.stale === true || staleHit === true
      const lastError = (live !== null && live !== undefined && typeof live.lastError === 'string' && live.lastError !== '')
        ? live.lastError
        : data.error
      const restarts = live !== null && live !== undefined ? Number(live.restarts) || 0 : 0
      const actual = actualHotkeyText(live, hotkeys[0] ?? s.hotkey)
      const sessionMissing = s.targetMode === 'session' && s.targetSessionId === ''
      const dotTitle = ready ? t('state.ready') : (lastError === '' ? t('state.notRunning') : errorText(lastError, t))

      const dirtyKeys = Object.keys(dirty)
      const canSave = busy !== 'save' && !sessionMissing

      const save = async () => {
        // 先查「配置本身不完整」的情况，再谈有没有改动：否则 session 模式下只会看到「没有改动」
        if (sessionMissing) {
          setStatus({ text: t('status.sessionMissing'), cls: 'err' })
          return
        }
        if (dirtyKeys.length === 0) {
          setStatus({ text: t('status.noChanges'), cls: '' })
          return
        }
        const nextHotkeys = hotkeys.map((item) => (typeof item === 'string' ? item.trim() : '')).filter((item) => item !== '')
        const hotkeysDirty = dirty.hotkeys === true || dirty.hotkey === true
        if (hotkeysDirty && nextHotkeys.length === 0) {
          setStatus({ text: t('status.needHotkey'), cls: 'err' })
          return
        }
        const payload = buildPatch(s, dirtyKeys, nextHotkeys)
        if (Object.keys(payload).length === 0) {
          setStatus({ text: t('status.nothingToSend'), cls: '' })
          return
        }
        setBusy('save')
        setStatus({ text: t('status.saving'), cls: '' })
        try {
          const body = await postJson(`${API}/settings`, payload)
          if (body === null || body === undefined || body.ok !== true) {
            setStatus({ text: t('status.saveFail', { error: (body !== null && body !== undefined && body.error) ? body.error : t('err.noResponse') }), cls: 'err' })
            return
          }
          const nextSettings = mergeSettings(body.settings)
          rememberName(nextSettings)
          setDraft(nextSettings)
          setDirty({})
          const warnings = Array.isArray(body.warnings) ? body.warnings : []
          // 旧宿主只认老字段：把我们刚提交的 key 逐个核对一遍
          const rawSettings = body.settings !== null && body.settings !== undefined ? body.settings : {}
          const droppedKeys = Object.keys(payload).filter((key) => !Object.prototype.hasOwnProperty.call(rawSettings, key))
          if (droppedKeys.length > 0) setStaleHit(true)
          // saved:false = 写盘失败（只在内存生效），单独提示，不再报「已保存」
          if (body.saved === false) {
            setStatus({ text: t('status.writeFailed'), cls: 'warn' })
          } else {
            const liveState = await waitForReady(body.restarted === true)
            const actualNow = actualHotkeyText(liveState, (nextSettings.hotkeys ?? [])[0] ?? '')
            if (liveState === null || liveState === undefined) {
              setStatus({ text: t('status.savedUnknown'), cls: 'warn' })
            } else if (liveState.ready === true) {
              setStatus({ text: t('status.savedOk', { hotkey: actualNow === '' ? t('live.none') : actualNow }), cls: 'ok' })
            } else {
              const reason = typeof liveState.lastError === 'string' && liveState.lastError !== ''
                ? liveState.lastError
                : t('status.helperNoReady')
              setStatus({ text: t('status.savedNoReady', { error: reason }), cls: 'err' })
            }
          }
          if (warnings.length > 0) {
            setStatus((prev) => ({
              text: t('status.warnAppend', {
                text: prev.text === '' ? t('status.saved') : prev.text,
                list: warnings.map((item) => errorText(item, t)).join(t('sep.semicolon')),
              }),
              cls: prev.cls === 'ok' ? 'warn' : prev.cls,
            }))
          }
          if (droppedKeys.length > 0) {
            setStatus((prev) => ({
              text: t('status.droppedAppend', {
                text: prev.text === '' ? t('status.saved') : prev.text,
                keys: droppedKeys.join(t('sep.list')),
              }),
              cls: 'warn',
            }))
          }
          await reload()
        } catch (error) {
          const info = actionError(error, t)
          if (info.stale) setStaleHit(true)
          setStatus({ text: t('status.saveFail', { error: info.text }), cls: 'err' })
        } finally {
          setBusy('')
        }
      }

      const runCapture = async () => {
        setBusy('capture')
        setCaptureResult(null)
        try {
          const body = await postJson(`${API}/capture`, {})
          if (body !== null && body !== undefined && body.ok === true) setCaptureResult({ ok: true, text: t('capture.ok') })
          else setCaptureResult({ ok: false, text: t('capture.fail', { error: (body !== null && body !== undefined && body.error) ? body.error : t('err.noResponse') }) })
        } catch (error) {
          const info = actionError(error, t)
          if (info.stale) setStaleHit(true)
          setCaptureResult({ ok: false, text: t('capture.fail', { error: info.text }) })
        } finally {
          setBusy('')
        }
      }

      const probeHotkey = async () => {
        const candidate = (hotkeys[0] ?? '').trim() !== '' ? hotkeys[0].trim() : (s.hotkey ?? '')
        setBusy('probe')
        setProbe(null)
        try {
          const body = await postJson(`${API}/test-hotkey`, { hotkey: candidate })
          setProbe({
            ok: body !== null && body !== undefined && body.ok === true,
            hotkey: (body !== null && body !== undefined && body.hotkey) ? body.hotkey : candidate,
            error: (body !== null && body !== undefined && body.error) ? body.error : '',
          })
        } catch (error) {
          const info = actionError(error, t)
          if (info.stale) setStaleHit(true)
          setProbe({ ok: false, hotkey: candidate, error: info.text })
        } finally {
          setBusy('')
        }
      }

      const resetPanel = async () => {
        setBusy('reset')
        setResetResult(null)
        try {
          const body = await postJson(`${API}/panel-reset`, {})
          if (body !== null && body !== undefined && body.ok === true) setResetResult({ ok: true, text: t('reset.ok') })
          else setResetResult({ ok: false, text: t('reset.fail', { error: (body !== null && body !== undefined && body.error) ? body.error : t('err.noResponse') }) })
        } catch (error) {
          const info = actionError(error, t)
          if (info.stale) setStaleHit(true)
          setResetResult({ ok: false, text: t('reset.fail', { error: info.text }) })
        } finally {
          setBusy('')
        }
      }

      const name = displayLabel(s, t)
      const autoTitleId = useUid('db-card-title-')
      const headId = titleId !== undefined && titleId !== null ? titleId : autoTitleId
      const sessionSelectId = useUid('db-target-session-')
      const modeSelectId = useUid('db-target-mode-')

      const warningBoxes = []
      if (stale) {
        warningBoxes.push(h('div', { key: 'stale', className: 'db-warn', role: 'alert' }, t('warn.stale')))
      }
      if (!ready && lastError !== '') {
        warningBoxes.push(h('div', { key: 'err', className: 'db-err', role: 'status' }, t('warn.notReady', { error: errorText(lastError, t) })))
      }
      if (restarts > 0) {
        warningBoxes.push(h('div', { key: 'restarts', className: 'db-warn' },
          t('warn.restarts', { count: restarts, suffix: ready ? t('warn.restarts.ready') : t('warn.restarts.notReady') })))
      }
      if (Array.isArray(data.warnings) && data.warnings.length > 0) {
        warningBoxes.push(h('div', { key: 'warnings', className: 'db-warn' }, t('warn.host', {
          list: data.warnings.map((item) => errorText(item, t)).join(t('sep.semicolon')),
        })))
      }

      const hotkeyRows = hotkeys.map((value, index) => h(Field, {
        key: `hotkey-${index}`,
        label: index === 0 ? t('field.hotkey.main') : t('field.hotkey.backup', { index }),
        hint: index === 0 ? t('hint.hotkey.main') : undefined,
      }, h('div', { className: 'db-row' },
        h(KeyRecorder, {
          value: value,
          mode: 'hotkey',
          label: index === 0 ? t('field.hotkey.main') : t('field.hotkey.backup', { index }),
          t,
          onChange: (next) => setHotkeyAt(index, next),
        }),
        h('button', {
          type: 'button',
          className: 'db-mini',
          onClick: () => removeHotkey(index),
          disabled: hotkeys.length <= 1,
          title: hotkeys.length <= 1 ? t('action.delete.disabled') : t('action.delete.title'),
        }, t('action.delete')))))

      const keymapRows = KEYMAP_KEYS.map((key) => h(Field, {
        key: `keymap-${key}`,
        label: t('keymap.' + key),
      }, h(KeyRecorder, {
        value: s.keymap[key] ?? '',
        mode: 'keymap',
        label: t('rec.label.keymap', { label: t('keymap.' + key) }),
        t,
        onChange: (next) => setKeymap(key, next),
      })))

      const subText = data.loading
        ? t('card.sub.loading')
        : (data.error !== '' ? t('card.sub.failed') : t('card.sub.targets', { count: data.targets.length }))

      return h('div', { className: `db-card${embedded ? ' db-embedded' : ''}`, style: { '--db-accent': s.accent }, 'data-plugin': PLUGIN_ID },
        h('div', { className: 'db-head' },
          h('span', {
            className: 'db-dot',
            'data-ready': ready ? '1' : '0',
            role: 'img',
            'aria-label': ready ? t('state.ready') : t('state.notReady'),
            title: dotTitle,
          }),
          h('span', { className: 'db-title', id: headId }, t('card.title', { name })),
          h('span', { className: 'db-en' }, NAME_EN),
          h('span', { className: 'db-accent-dot', title: t('card.accentDot'), 'aria-hidden': 'true' }),
          h('span', { className: 'db-sub' }, subText),
          embedded ? null : h('button', {
            type: 'button',
            className: 'db-x',
            onClick: onClose,
            title: t('card.closeTitle'),
            'aria-label': t('card.closeAria'),
          }, '✕')),
        h('p', { className: 'db-desc' }, t('card.subtitle')),
        warningBoxes,
        h('div', { className: 'db-toolbar' },
          h('button', { type: 'button', className: 'db-btn', onClick: runCapture, disabled: busy === 'capture' },
            busy === 'capture' ? t('action.capture.busy') : t('action.capture')),
          h('button', { type: 'button', className: 'db-btn ghost', onClick: probeHotkey, disabled: busy === 'probe' },
            busy === 'probe' ? t('action.probe.busy') : t('action.probe')),
          h('button', { type: 'button', className: 'db-btn ghost', onClick: () => { void reload() } }, t('action.reload')),
          captureResult !== null
            ? h('span', { className: `db-status ${captureResult.ok ? 'ok' : 'err'}` }, captureResult.text)
            : null,
          probe !== null
            ? h('span', { className: `db-status ${probe.ok ? 'ok' : 'err'}`, role: 'status', 'aria-live': 'polite' },
                probe.ok ? t('probe.ok', { hotkey: probe.hotkey }) : t('probe.fail', { error: probe.error === '' ? t('probe.occupied') : probe.error }))
            : null),
        h('div', { className: 'db-live' }, t('live.hotkey'), h('b', null, actual === '' ? t('live.none') : actual)),

        h('div', { className: 'db-sec' },
          h('h4', { className: 'db-sec-title' }, t('section.hotkeys')),
          h('div', { className: 'db-grid' },
            hotkeyRows,
            h(Field, { label: t('field.hotkey.add') },
              h('div', { className: 'db-row' },
                h('button', {
                  type: 'button',
                  className: 'db-btn ghost',
                  onClick: addHotkey,
                  disabled: hotkeys.length >= MAX_HOTKEYS,
                }, t('action.addHotkey')),
                h('span', { className: 'db-hint-inline' }, t('hint.hotkey.max', { count: MAX_HOTKEYS })))))),

        h('div', { className: 'db-sec' },
          h('h4', { className: 'db-sec-title' }, t('section.panel')),
          h('div', { className: 'db-grid' },
            h(Field, { label: t('field.panelOpacity'), htmlFor: 'db-panel-opacity', hint: t('hint.panelOpacity') },
              h('div', { className: 'db-row' },
                h('input', {
                  id: 'db-panel-opacity',
                  className: 'db-range',
                  type: 'range',
                  min: '0.55',
                  max: '1',
                  step: '0.01',
                  value: s.panelOpacity,
                  onChange: numberHandler('panelOpacity', 0.55, 1),
                }),
                h('span', { className: 'db-num' }, Number(s.panelOpacity).toFixed(2)))),
            h(Field, { label: t('field.panelWidth'), htmlFor: 'db-panel-width' },
              h('div', { className: 'db-row' },
                h('input', {
                  id: 'db-panel-width',
                  className: 'db-range',
                  type: 'range',
                  min: '560',
                  max: '900',
                  step: '10',
                  value: s.panelWidth,
                  onChange: numberHandler('panelWidth', 560, 900),
                }),
                h('span', { className: 'db-num' }, t('unit.px', { value: Math.round(Number(s.panelWidth)) })))),
            h(Field, { label: t('field.panelOffset'), htmlFor: 'db-panel-offset' },
              h('div', { className: 'db-row' },
                h('input', {
                  id: 'db-panel-offset',
                  className: 'db-range',
                  type: 'range',
                  min: '0',
                  max: '80',
                  step: '1',
                  value: s.panelOffsetY,
                  onChange: numberHandler('panelOffsetY', 0, 80),
                }),
                h('span', { className: 'db-num' }, t('unit.px', { value: Math.round(Number(s.panelOffsetY)) })))),
            h(Field, { label: t('field.panelMemory'), htmlFor: 'db-panel-memory', hint: t('hint.panelMemory') },
              h('label', { className: 'db-check', htmlFor: 'db-panel-memory' },
                h('input', {
                  id: 'db-panel-memory',
                  type: 'checkbox',
                  checked: s.panelMemory !== false,
                  onChange: checkHandler('panelMemory'),
                }),
                s.panelMemory !== false ? t('check.on') : t('check.off'))),
            h(Field, { label: t('field.panelPos') },
              h('div', { className: 'db-row' },
                h('button', { type: 'button', className: 'db-btn ghost', onClick: resetPanel, disabled: busy === 'reset' }, t('action.resetPanel')),
                resetResult !== null
                  ? h('span', { className: `db-status ${resetResult.ok ? 'ok' : 'err'}`, role: 'status', 'aria-live': 'polite' }, resetResult.text)
                  : null)),
            h(Field, { label: t('field.inputHistory'), htmlFor: 'db-input-history', hint: t('hint.inputHistory') },
              h('div', { className: 'db-row' },
                h('input', {
                  id: 'db-input-history',
                  className: 'db-range',
                  type: 'range',
                  min: '0',
                  max: '20',
                  step: '1',
                  value: s.inputHistory,
                  onChange: numberHandler('inputHistory', 0, 20),
                }),
                h('span', { className: 'db-num' }, t('unit.entries', { count: Math.round(Number(s.inputHistory)) })))),
            h(Field, { label: t('field.accent'), htmlFor: 'db-accent' },
              h('input', {
                id: 'db-accent',
                className: 'db-color',
                type: 'color',
                value: s.accent,
                onChange: (event) => setValue('accent', event.target.value),
              })),
            h(Field, { label: t('field.dim'), htmlFor: 'db-dim' },
              h('div', { className: 'db-row' },
                h('input', {
                  id: 'db-dim',
                  className: 'db-range',
                  type: 'range',
                  min: '0',
                  max: '0.85',
                  step: '0.05',
                  value: s.dim,
                  onChange: numberHandler('dim', 0, 0.85),
                }),
                h('span', { className: 'db-num' }, t('unit.percent', { value: Math.round(Number(s.dim) * 100) })))))),

        h('div', { className: 'db-sec' },
          h('h4', { className: 'db-sec-title' }, t('section.target')),
          h('div', { className: 'db-grid' },
            h(Field, { label: t('field.targetMode'), htmlFor: modeSelectId, hint: t('hint.targetMode') },
              h('select', {
                id: modeSelectId,
                className: 'db-select',
                value: s.targetMode,
                onChange: (event) => setValue('targetMode', event.target.value),
              }, TARGET_MODES.map((mode) => h('option', { key: mode, value: mode }, t('targetMode.' + mode))))),
            s.targetMode === 'session'
              ? h(Field, { label: t('field.targetSession'), htmlFor: sessionSelectId, hint: t('hint.targetSession') },
                  h('select', {
                    id: sessionSelectId,
                    className: 'db-select',
                    value: s.targetSessionId,
                    onChange: (event) => setValue('targetSessionId', event.target.value),
                  },
                    h('option', { value: '' }, t('targetSession.none')),
                    data.targets.map((target) => h('option', { key: target.id, value: target.id },
                      `${target.title}${target.busy ? ' ●' : ''}${target.live === false ? t('targetSession.offline') : ''}`))))
              : null,
            h(Field, { label: t('field.askPath'), htmlFor: 'db-ask-path', hint: t('hint.askPath') },
              h('label', { className: 'db-check', htmlFor: 'db-ask-path' },
                h('input', {
                  id: 'db-ask-path',
                  type: 'checkbox',
                  checked: s.askPath === true,
                  onChange: checkHandler('askPath'),
                }),
                t('check.askPath'))),
            h(Field, { label: t('field.context') },
              h('div', { className: 'db-row' },
                h('label', { className: 'db-check', htmlFor: 'db-ocr' },
                  h('input', { id: 'db-ocr', type: 'checkbox', checked: s.ocr !== false, onChange: checkHandler('ocr') }), t('check.ocr')),
                h('label', { className: 'db-check', htmlFor: 'db-wininfo' },
                  h('input', { id: 'db-wininfo', type: 'checkbox', checked: s.windowInfo !== false, onChange: checkHandler('windowInfo') }), t('check.windowInfo')),
                h('label', { className: 'db-check', htmlFor: 'db-attach' },
                  h('input', { id: 'db-attach', type: 'checkbox', checked: s.attachImage !== false, onChange: checkHandler('attachImage') }), t('check.attachImage'))))),
          sessionMissing
            ? h('div', { className: 'db-err', role: 'status' }, t('err.sessionMissing.inline'))
            : null),

        h('div', { className: 'db-sec' },
          h('h4', { className: 'db-sec-title' }, t('section.keymap')),
          h('div', { className: 'db-grid' }, keymapRows),
          h('div', { className: 'db-row', style: { marginTop: 10 } },
            h('button', {
              type: 'button',
              className: 'db-mini',
              onClick: () => {
                const base = draft !== null ? draft : serverNormalized
                const nextKeymap = { ...KEYMAP_DEFAULTS }
                setDraft({ ...base, keymap: nextKeymap })
                markDirty({ keymap: nextKeymap })
                clearSoftStatus()
              },
            }, t('action.resetKeymap')),
            h('span', { className: 'db-hint-inline' }, t('hint.keymap', {
              dispatch: s.keymap.dispatch,
              shot: s.keymap.shot,
              note: s.keymap.note,
              cycle: s.keymap.cycle,
              cancel: s.keymap.cancel,
            })))),

        h('div', { className: 'db-sec' },
          h('h4', { className: 'db-sec-title' }, t('section.copy')),
          h('div', { className: 'db-grid' },
            h(Field, { label: t('field.language'), htmlFor: 'db-language' },
              h('select', {
                id: 'db-language',
                className: 'db-select',
                value: s.language,
                onChange: (event) => setValue('language', event.target.value),
              }, I18N_LANGS.map((lang) => h('option', { key: lang, value: lang }, I18N_LANG_LABELS[lang])))),
            h(Field, { label: t('field.displayName'), htmlFor: 'db-display-name', hint: t('hint.displayName') },
              h('input', {
                id: 'db-display-name',
                className: 'db-input',
                type: 'text',
                value: s.displayName,
                onChange: (event) => setValue('displayName', event.target.value),
              })),
            h(Field, { label: t('field.placeholder'), htmlFor: 'db-placeholder', hint: t('hint.placeholder') },
              h('input', {
                id: 'db-placeholder',
                className: 'db-input',
                type: 'text',
                value: s.inputPlaceholder,
                placeholder: t('placeholder.input'),
                onChange: (event) => setValue('inputPlaceholder', event.target.value),
              })),
            h(Field, { label: t('field.overlayHint'), htmlFor: 'db-overlay-hint', hint: t('hint.overlayHint') },
              h('input', {
                id: 'db-overlay-hint',
                className: 'db-input',
                type: 'text',
                value: s.overlayHint,
                placeholder: t('placeholder.overlay'),
                onChange: (event) => setValue('overlayHint', event.target.value),
              })))),

        h('div', { className: 'db-foot' },
          h('span', {
            className: `db-status ${status.cls}`,
            role: 'status',
            'aria-live': 'polite',
          }, status.text === '' ? t('status.pending', { count: dirtyKeys.length }) : status.text),
          h('button', {
            type: 'button',
            className: 'db-btn',
            onClick: save,
            disabled: !canSave,
            title: sessionMissing ? t('action.save.titleBlocked') : t('action.save.title'),
          }, busy === 'save' ? t('action.save.busy') : (dirtyKeys.length > 0 ? t('action.saveCount', { count: dirtyKeys.length }) : t('action.save')))),
        h('p', { className: 'db-footline' }, lastBountyLine(live, t)))
    }

    /* -------------------------------------------------------- 入口组件 */

    function SettingsSection() {
      React.useEffect(() => { injectCss() }, [])
      return h(SettingsBody, { embedded: true })
    }

    function PluginCard(props) {
      React.useEffect(() => { injectCss() }, [])
      const summary = useStateSummary()
      const [fallbackOpen, setFallbackOpen] = React.useState(false)
      const inline = props !== null && props !== undefined && props.inlineDrawer === true
      const t = React.useMemo(() => makeT(summary.settings.language), [summary.settings.language])
      const name = displayLabel(summary.settings, t)
      const open = (event) => {
        if (inline) setFallbackOpen(true)
        else drawerBus.open(event !== undefined && event !== null ? event.currentTarget : null)
      }
      return h(React.Fragment, null,
        h('div', { className: 'db-plugin-card' },
          h('span', { className: 'db-plugin-emoji' }, '🎯'),
          h('div', { className: 'db-plugin-main' },
            h('div', { className: 'db-plugin-title' }, `${name} · ${NAME_EN}`),
            h('div', { className: 'db-plugin-desc' }, t('card.subtitle'))),
          h('button', { type: 'button', className: 'db-btn ghost', onClick: open }, t('action.openSettings')),
          h('button', { type: 'button', className: 'db-btn ghost', onClick: () => { void postJson(`${API}/capture`, {}).catch(() => null) } }, t('action.capture'))),
        inline && fallbackOpen ? h(Drawer, { onClose: () => setFallbackOpen(false) }) : null)
    }

    function CaptureIcon() {
      return h('svg', {
        width: 15,
        height: 15,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('circle', { cx: 8, cy: 8, r: 2.3 }),
        h('path', { d: 'M8 1.3v2.1M8 12.6v2.1M1.3 8h2.1M12.6 8h2.1' }),
        h('path', { d: 'M3.3 3.3h2.1M3.3 3.3v2.1M12.7 12.7h-2.1M12.7 12.7v-2.1' }))
    }

    /** 会话头部（“更多” 左边）的紧凑入口：点一下直接开框选，失败才展开设置抽屉。 */
    function HeaderAction() {
      React.useEffect(() => { injectCss() }, [])
      const summary = useStateSummary()
      const [busy, setBusy] = React.useState(false)
      const ready = summary.live !== null && summary.live !== undefined && summary.live.ready === true
      const actual = actualHotkeyText(summary.live, (summary.settings.hotkeys ?? [])[0] ?? summary.settings.hotkey)
      const t = React.useMemo(() => makeT(summary.settings.language), [summary.settings.language])
      const name = displayLabel(summary.settings, t)
      const trigger = async (event) => {
        if (busy) return
        setBusy(true)
        try {
          await postJson(`${API}/capture`, {})
        } catch {
          drawerBus.open(event !== undefined && event !== null ? event.currentTarget : null)
        } finally {
          setBusy(false)
        }
      }
      return h('button', {
        type: 'button',
        className: 'db-headbtn',
        'data-ready': ready ? '1' : '0',
        'aria-busy': busy ? 'true' : 'false',
        title: t('header.title', { name, suffix: actual === '' ? '' : t('header.hotkeySuffix', { hotkey: actual }) }),
        'aria-label': t('header.aria', { name }),
        onClick: trigger,
        onContextMenu: (event) => {
          event.preventDefault()
          drawerBus.open(event.currentTarget)
        },
      }, h(CaptureIcon))
    }

    /* ------------------------------------------------------------ 注册 */

    function apply(ctx) {
      let slots = null
      try {
        slots = ctx.slots !== undefined && ctx.slots !== null ? ctx.slots : ctx.get('slots')
      } catch {
        slots = null
      }
      if (slots === null || slots === undefined) return
      try { injectCss() } catch { /* 无 document 的环境（headless 自测） */ }

      // 探不到声明就当作「这个构建没有该槽位」：不注册、不报错。
      // （真实 DSH 一定带 slots.spec；只有旧 stub/极简 loader 没有，此时退回盲注册。）
      const canProbe = typeof slots.spec === 'function'
      const declared = (key) => {
        if (!canProbe) return true
        try {
          return slots.spec(key) !== undefined
        } catch {
          return false
        }
      }

      const mount = (key, options, component) => {
        if (!declared(key)) return false
        try {
          slots.inject(key, () => slots.register({ ...options, name: key }, component))
          return true
        } catch {
          return false
        }
      }

      const hasOverlay = declared('shell.overlay')
      const pluginCardComponent = (props) => h(PluginCard, { ...props, inlineDrawer: !hasOverlay })

      // 侧栏底部不再放入口（会挤在账号行里、窄侧栏把中文竖排）；改到会话头部「更多」左边。
      mount('conversation.session.header.actions', { id: PLUGIN_ID, order: ORDER }, HeaderAction)
      mount('settings.section', { id: PLUGIN_ID, order: ORDER, label: () => NAME_CACHE.label }, SettingsSection)
      mount('shell.overlay', { id: `${PLUGIN_ID}-drawer`, order: ORDER }, OverlayHost)
      mount('settings.plugins.tab', { id: PLUGIN_ID, order: ORDER, label: () => NAME_CACHE.label }, pluginCardComponent)
      // 老构建（没有 slots.spec 可探）里插件页卡片还叫 settings.plugin.item；真实构建 spec 会说没有，就不碰
      if (!canProbe) mount('settings.plugin.item', { id: PLUGIN_ID, order: ORDER }, pluginCardComponent)
    }

    return {
      apply,
      inject: ['slots'],
      name: 'frame-and-send',
      // 仅供本地自测（QA 目录）直接渲染/断言，不参与宿主契约
      __internals: {
        SettingsBody, KeyRecorder, Drawer, normalizeKey, mergeSettings, actualHotkeyText, buildPatch, DEFAULTS,
        I18N, I18N_LANGS, I18N_LANG_LABELS, makeT, resolveLang, normalizeLang, displayLabel,
        t: makeT(DEFAULTS.language),
      },
    }
  },
})
}
