// Chromatic Cloud Core: logo plate + BetterNCM-style plugin panel.
// Visual rules live in /DESIGN.md; this file only builds the DOM.
function el(tag, attrs, text) {
  const node = document.createElement(tag)
  if (attrs) for (const k in attrs) node.setAttribute(k, attrs[k])
  if (text !== undefined) node.textContent = text
  return node
}

let badge = null
let panel = null
let body = null
let currentTab = "plugins"
let activeConfig = null

// Window-like panel geometry: drag the title bar to move, drag any edge or
// corner to stretch the panel (content reflows at constant font size, e.g.
// the Wallpaper Engine gallery gains columns), double-click the title bar or
// press the maximize button to fill the client. No CSS zoom anywhere.
const RECT_KEY = "cc-panel-rect"
const DEFAULT_RECT = { x: 16, y: 52, w: 420, h: 560 }
const MIN_W = 340
const MIN_H = 300
let rect = Object.assign({}, DEFAULT_RECT)
let restoreRect = null
let sizeBtn = null
let maxBtn = null
let dragCleanup = null

function viewW() { return document.documentElement.clientWidth || window.innerWidth || 1024 }
function viewH() { return document.documentElement.clientHeight || window.innerHeight || 768 }

function loadRect() {
  try {
    const raw = localStorage.getItem(RECT_KEY)
    if (!raw) return
    const s = JSON.parse(raw)
    const num = v => typeof v === "number" && isFinite(v) ? v : NaN
    const r = { x: num(s.x), y: num(s.y), w: num(s.w), h: num(s.h) }
    if (!isFinite(r.x) || !isFinite(r.y) || !isFinite(r.w) || !isFinite(r.h)) return
    rect = r
    if (s.maximized && s.restore && isFinite(num(s.restore.x))) {
      restoreRect = {
        x: num(s.restore.x), y: num(s.restore.y),
        w: num(s.restore.w), h: num(s.restore.h)
      }
    }
  } catch (e) {}
}

function saveRect() {
  try {
    const payload = Object.assign({}, rect)
    if (restoreRect) payload.maximized = true, payload.restore = Object.assign({}, restoreRect)
    localStorage.setItem(RECT_KEY, JSON.stringify(payload))
  } catch (e) {}
}

function clampRect() {
  const W = viewW(), H = viewH()
  rect.w = Math.round(Math.max(MIN_W, Math.min(rect.w, W - 8)))
  rect.h = Math.round(Math.max(MIN_H, Math.min(rect.h, H - 8)))
  rect.x = Math.round(Math.max(0, Math.min(rect.x, W - rect.w)))
  rect.y = Math.round(Math.max(0, Math.min(rect.y, H - rect.h)))
  if (restoreRect) {
    restoreRect.w = Math.round(Math.max(MIN_W, Math.min(restoreRect.w, W - 8)))
    restoreRect.h = Math.round(Math.max(MIN_H, Math.min(restoreRect.h, H - 8)))
    restoreRect.x = Math.round(Math.max(0, Math.min(restoreRect.x, W - restoreRect.w)))
    restoreRect.y = Math.round(Math.max(0, Math.min(restoreRect.y, H - restoreRect.h)))
  }
  return rect
}

function applyRect() {
  if (!panel) return
  clampRect()
  panel.style.left = rect.x + "px"
  panel.style.top = rect.y + "px"
  panel.style.width = rect.w + "px"
  panel.style.height = rect.h + "px"
  panel.classList.toggle("cc-max", !!restoreRect)
  if (sizeBtn) {
    sizeBtn.textContent = rect.w + " × " + rect.h
    sizeBtn.title = "点击恢复默认尺寸 " + DEFAULT_RECT.w + " × " + DEFAULT_RECT.h
  }
  if (maxBtn) {
    maxBtn.textContent = restoreRect ? "❐" : "□"
    maxBtn.title = restoreRect ? "还原窗口" : "最大化"
    maxBtn.setAttribute("aria-label", maxBtn.title)
  }
}

function resetRect() {
  restoreRect = null
  rect = Object.assign({}, DEFAULT_RECT)
  applyRect()
  saveRect()
}

function setMaximized(on) {
  if (on) {
    if (!restoreRect) restoreRect = Object.assign({}, rect)
    rect = { x: 8, y: 8, w: viewW() - 16, h: viewH() - 16 }
  } else {
    rect = restoreRect ? Object.assign({}, restoreRect) : Object.assign({}, DEFAULT_RECT)
    restoreRect = null
  }
  applyRect()
  saveRect()
}

function endDrag() {
  if (!dragCleanup) return
  const fn = dragCleanup
  dragCleanup = null
  fn()
}

function beginDrag(e, mode, dir) {
  if (!panel || e.button !== 0 || restoreRect) return
  if (e.target.closest) {
    if (mode === "move" && e.target.closest("button, input, select, a, .cc-resize")) return
    if (mode === "resize" && !e.target.closest(".cc-resize")) return
  }
  e.preventDefault()
  e.stopPropagation()
  endDrag()
  const pid = e.pointerId
  const captureTarget = e.currentTarget
  const start = {
    mx: e.clientX, my: e.clientY,
    x: rect.x, y: rect.y, w: rect.w, h: rect.h
  }
  document.body.classList.add("cc-panel-drag")
  try {
    if (captureTarget && captureTarget.setPointerCapture) captureTarget.setPointerCapture(pid)
  } catch (err) {}
  const onMove = ev => {
    if (pid !== undefined && ev.pointerId !== pid) return
    const dx = ev.clientX - start.mx
    const dy = ev.clientY - start.my
    const W = viewW(), H = viewH()
    if (mode === "move") {
      rect.x = Math.round(Math.max(0, Math.min(start.x + dx, W - start.w)))
      rect.y = Math.round(Math.max(0, Math.min(start.y + dy, H - start.h)))
    } else {
      let x = start.x, y = start.y, w = start.w, h = start.h
      if (dir.indexOf("e") >= 0) w = Math.max(MIN_W, Math.min(start.w + dx, W - start.x))
      if (dir.indexOf("s") >= 0) h = Math.max(MIN_H, Math.min(start.h + dy, H - start.y))
      if (dir.indexOf("w") >= 0) {
        const nx = Math.max(0, Math.min(start.x + dx, start.x + start.w - MIN_W))
        w = start.w + (start.x - nx)
        x = nx
      }
      if (dir.indexOf("n") >= 0) {
        const ny = Math.max(0, Math.min(start.y + dy, start.y + start.h - MIN_H))
        h = start.h + (start.y - ny)
        y = ny
      }
      rect = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
    }
    applyRect()
  }
  const onUp = ev => {
    if (ev && pid !== undefined && ev.pointerId !== undefined && ev.pointerId !== pid) return
    endDrag()
    saveRect()
  }
  dragCleanup = () => {
    document.removeEventListener("pointermove", onMove)
    document.removeEventListener("pointerup", onUp)
    document.removeEventListener("pointercancel", onUp)
    window.removeEventListener("blur", onUp)
    try {
      if (captureTarget && captureTarget.releasePointerCapture)
        captureTarget.releasePointerCapture(pid)
    } catch (err) {}
    document.body.classList.remove("cc-panel-drag")
  }
  document.addEventListener("pointermove", onMove)
  document.addEventListener("pointerup", onUp)
  document.addEventListener("pointercancel", onUp)
  window.addEventListener("blur", onUp)
}

// The badge floats above the stock logo in the sidebar. While the vinyl /
// lyrics detail page is on screen that sidebar is gone and the detail page's
// own back/dropdown button sits in the same corner, so the badge must get out
// of the way instead of covering it.
let vinylOn = false
let vinylObserver = null
let vinylTimer = null
let vinylPending = false

function checkVinyl() {
  const vp = document.getElementById("vinyl-page-container")
  let on = false
  if (vp) {
    const cs = getComputedStyle(vp)
    on = cs.display !== "none" && cs.visibility !== "hidden"
  }
  if (on === vinylOn) return
  vinylOn = on
  if (badge) badge.classList.toggle("cc-hidden", on)
  if (on && panel) panel.classList.remove("cc-open")
  if (!on) positionBadge()
}

function scheduleVinylCheck() {
  if (vinylPending) return
  vinylPending = true
  const run = () => { vinylPending = false; checkVinyl() }
  if (window.requestAnimationFrame) window.requestAnimationFrame(run)
  else setTimeout(run, 16)
}

function startVinylWatch() {
  if (vinylObserver || vinylTimer) return
  checkVinyl()
  if (window.MutationObserver) {
    vinylObserver = new MutationObserver(scheduleVinylCheck)
    vinylObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class"]
    })
  }
  vinylTimer = setInterval(checkVinyl, 250)
}

function stopVinylWatch() {
  if (vinylObserver) { vinylObserver.disconnect(); vinylObserver = null }
  if (vinylTimer) { clearInterval(vinylTimer); vinylTimer = null }
  vinylOn = false
  vinylPending = false
  if (badge) badge.classList.remove("cc-hidden")
}

// One lamp per row, assigned from the slug so a plugin always keeps its colour.
const CC_LAMPS = ["sky", "mint", "lilac", "amber", "rose"]
function lampFor(slug) {
  let h = 0
  const s = String(slug || "")
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return CC_LAMPS[h % CC_LAMPS.length]
}

function row(title, version, meta, desc) {
  const r = el("div", { class: "cc-row" })
  const head = el("div", { class: "cc-row-head" })
  head.appendChild(el("span", { class: "cc-dot" }))
  head.appendChild(el("span", { class: "cc-row-title" }, title))
  if (version) head.appendChild(el("span", { class: "cc-row-ver" }, version))
  r.appendChild(head)
  if (meta) r.appendChild(el("div", { class: "cc-row-meta" }, meta))
  if (desc) r.appendChild(el("div", { class: "cc-row-desc" }, desc))
  return r
}

function renderPlugins() {
  body.textContent = ""
  const plugins = (window.betterncm && window.betterncm.plugins) || []
  if (!plugins.length) {
    body.appendChild(el("div", { class: "cc-note" },
      "未发现插件。请把带 manifest.json 的插件目录放到 plugins/ 下，重启客户端后刷新。"))
    return
  }
  for (const m of plugins) {
    const r = row(m.name, "v" + (m.version || "0.0.0"),
      `${m.author || "unknown"} · ${m.type || "extension"}`, m.description)
    r.style.setProperty("--cc-row-lamp", "var(--cc-" + lampFor(m.slug) + ")")

    const actions = el("div", { class: "cc-actions" })
    const configFn = window.__ccConfigFns && window.__ccConfigFns[m.slug]
    if (configFn) {
      const btn = el("button", { class: "cc-btn" }, "设置")
      btn.onclick = () => showConfig(m, configFn)
      actions.appendChild(btn)
    }
    const unloadBtn = el("button", { class: "cc-btn cc-quiet" }, "本次会话停用")
    unloadBtn.onclick = () => {
      const p = window.loadedPlugins && window.loadedPlugins[m.slug]
      if (p && p.unload) p.unload()
      unloadBtn.textContent = "已停用"
      unloadBtn.disabled = true
    }
    actions.appendChild(unloadBtn)
    r.appendChild(actions)
    body.appendChild(r)
  }
}

function ccMakeBtn(text, onClick, primary) {
  const btn = el("button", {
    class: "cc-btn" + (primary ? " cc-primary" : ""),
    type: "button"
  }, text == null ? "" : String(text))
  if (typeof onClick === "function") btn.onclick = onClick
  return btn
}

function ccMakeInput(value, options) {
  const input = document.createElement("input")
  input.className = "cc-input"
  input.type = "text"
  input.value = value == null ? "" : String(value)
  if (options && typeof options === "object") {
    for (const k in options) {
      const v = options[k]
      if (k === "className" || k === "class") { input.className = "cc-input " + v; continue }
      if (k === "style" && v && typeof v === "object") {
        for (const s in v) input.style[s] = v[s]
        continue
      }
      if (k.slice(0, 2) === "on" && typeof v === "function") {
        input.addEventListener(k.slice(2), v)
        continue
      }
      if (k === "value") { input.value = v == null ? "" : String(v); continue }
      if (v === undefined || v === null || v === false) continue
      if (v === true) input.setAttribute(k, "")
      else input.setAttribute(k, String(v))
    }
  }
  return input
}

function ccMakeSelect(options, selected, onChange) {
  // Tolerate both (options, selected, onChange) and (selected, options, onChange).
  if (!(Array.isArray(options) || (options && typeof options === "object")) &&
      (Array.isArray(selected) || (selected && typeof selected === "object"))) {
    const tmp = options; options = selected; selected = tmp;
  }
  const sel = document.createElement("select")
  sel.className = "cc-input cc-select"
  const list = Array.isArray(options)
    ? options.map(v => (v && typeof v === "object")
        ? { value: v.value !== undefined ? v.value : v.key, label: v.label !== undefined ? v.label : v.name }
        : { value: v, label: String(v) })
    : Object.keys(options || {}).map(k => ({ value: k, label: options[k] }))
  for (const item of list) {
    const opt = document.createElement("option")
    opt.value = item.value == null ? "" : String(item.value)
    opt.textContent = item.label == null ? "" : String(item.label)
    if (selected !== undefined && selected !== null &&
        String(selected) === String(item.value)) opt.selected = true
    sel.appendChild(opt)
  }
  if (typeof onChange === "function") sel.addEventListener("change", () => onChange(sel.value))
  return sel
}

function ccMakeCheckbox(text, checked, onChange) {
  if (text && typeof text === "object") {
    const o = text
    text = o.text !== undefined ? o.text : o.label
    checked = o.checked !== undefined ? o.checked : o.value
    onChange = o.onChange || o.onchange
  }
  const label = el("label", { class: "cc-check-row" })
  const box = document.createElement("input")
  box.type = "checkbox"
  box.className = "cc-check"
  if (checked) box.checked = true
  if (typeof onChange === "function") box.addEventListener("change", () => onChange(box.checked))
  label.appendChild(box)
  label.appendChild(document.createTextNode(text == null ? "" : String(text)))
  return label
}

function ccMakeText(text) {
  return el("div", { class: "cc-note" }, text == null ? "" : String(text))
}

// BetterNCM 1.x hands plugins an onConfig(tools) object whose helpers return
// DOM nodes; the legacy Chromatic Cloud convention ({ container }) is still
// supported because tools.container points at the same box.
function configTools(box) {
  return {
    container: box,
    makeBtn: ccMakeBtn,
    makeInput: ccMakeInput,
    makeSelect: ccMakeSelect,
    makeCheckbox: ccMakeCheckbox,
    makeText: ccMakeText,
    makeHint: ccMakeText
  }
}

function showConfig(manifest, configFn) {
  activeConfig = manifest.slug
  body.textContent = ""
  const head = el("div", { class: "cc-config-head" })
  const back = el("button", { class: "cc-btn cc-quiet" }, "← 返回")
  back.onclick = () => renderSourcesOrPlugins()
  head.appendChild(back)
  head.appendChild(el("div", { class: "cc-config-name" }, manifest.name))
  body.appendChild(head)

  const box = el("div", { class: "cc-config" })
  try {
    const node = configFn(configTools(box))
    if (node && node.nodeType === 1) box.appendChild(node)
  } catch (e) {
    box.appendChild(el("div", { class: "cc-note" }, "设置界面加载失败：" + e))
  }
  body.appendChild(box)
  body.scrollTop = 0
}

function renderSources() {
  body.textContent = ""
  body.appendChild(el("div", { class: "cc-note" },
    "兼容 BetterNCM 1.3.4 插件市场源。把下载的 .plugin 包放进 " +
    "%USERPROFILE%\\.chromatic\\cloudmusic.exe\\packages\\，重启后自动解压加载。"))
  const sources = (window.betterncm && window.betterncm.sources) || []
  for (const s of sources) {
    const r = row(s.name, "", "", "")
    r.style.setProperty("--cc-row-lamp", "var(--cc-lilac)")
    const a = el("a", { class: "cc-url", href: s.url, target: "_blank", rel: "noopener" }, s.url)
    // The embedded CEF 72 page has no popup handling, so plain links don't
    // open the browser. Route clicks through the host's open_url endpoint.
    a.addEventListener("click", ev => {
      ev.preventDefault()
      const url = String(s.url || "")
      if (!url) return
      if (window.betterncm && window.betterncm.app && window.betterncm.app.openUrl) {
        window.betterncm.app.openUrl(url)
      } else {
        window.betterncmFetch("/app/open_url?url=" + encodeURIComponent(url)).catch(() => {})
      }
    })
    r.appendChild(a)
    body.appendChild(r)
  }
  const patchBox = el("div", { class: "cc-config" })
  patchBox.appendChild(el("div", { class: "cc-config-name" }, "3.1.46 兼容补丁"))
  patchBox.appendChild(el("div", { class: "cc-note" },
    "随发行包附带 ArkTheme / LyricBarBlur / ActionEnhancement / Whats-The-Volume-Percentage-Now 四个补丁 .plugin。" +
    "把需要的补丁放进 packages\\ 并移除同 slug 的原版包后重启即可（详见 compat-patches\\README.md）。"))
  patchBox.appendChild(ccMakeBtn("打开补丁目录", () => {
    window.betterncmFetch("/app/datapath").then(r => r.text()).then(dataPath => {
      const base = String(dataPath || "").trim().replace(/[\\/]+$/, "")
      if (!base) return
      const patchDir = base + "\\compat-patches"
      return window.betterncm.fs.exists(patchDir).then(exists => {
        const target = exists ? patchDir : base
        return window.betterncm.app.exec('explorer.exe "' + target + '"')
      })
    }).catch(() => {})
  }, false))
  body.appendChild(patchBox)
}

function renderSourcesOrPlugins() {
  activeConfig = null
  if (currentTab === "sources") renderSources()
  else renderPlugins()
  for (const t of panel.querySelectorAll(".cc-tab")) {
    t.classList.toggle("cc-active", t.dataset.ccTab === currentTab && !activeConfig)
  }
}

function positionBadge() {
  if (!badge || !badge.isConnected) return
  let rect = null
  const logo = document.querySelector(".cmd-icon-logo")
  if (logo) {
    const svg = logo.querySelector("svg") || logo
    const r = svg.getBoundingClientRect()
    if (r.width >= 16 && r.height >= 16 && r.width <= 64 && r.height <= 64) rect = r
  }
  const root = document.documentElement
  root.style.setProperty("--cc-badge-x", (rect ? rect.left : 34) + "px")
  root.style.setProperty("--cc-badge-y", (rect ? rect.top : 22) + "px")
  root.style.setProperty("--cc-badge-size", (rect ? Math.round(Math.max(rect.width, rect.height)) : 28) + "px")
}

function applyLogo() {
  if (!badge) return
  const dp = (window.betterncm_native && window.betterncm_native.app &&
    typeof window.betterncm_native.app.datapath === "function")
    ? String(window.betterncm_native.app.datapath() || "") : ""
  if (!dp || !window.betterncm || !window.betterncm.fs) return
  const sep = dp.indexOf("\\") >= 0 ? "\\" : "/"
  const logoPath = [dp, "plugins", "cc-core", "logo.png"].join(sep)
  window.betterncm.fs.mountFile(logoPath).then(url => {
    if (!url || !badge) return
    badge.style.backgroundImage = 'url("' + url + '")'
    badge.classList.add("cc-logo")
  }).catch(() => {})
}

plugin.onLoad(function () {
  if (document.querySelector("[data-cc-badge]")) return

  loadRect()
  badge = el("div", { "data-cc-badge": "1", role: "button", "aria-label": "Chromatic Cloud 插件管理" })
  badge.title = "Chromatic Cloud · 点击打开插件管理面板"
  document.documentElement.setAttribute("data-cc-badge-on", "1")
  applyLogo()

  panel = el("div", { "data-cc-panel": "1" })
  const head = el("div", { class: "cc-head", title: "拖动移动 · 双击最大化" })
  const headText = el("div", {})
  headText.appendChild(el("div", { class: "cc-head-title" }, "Chromatic Cloud"))
  headText.appendChild(el("div", { class: "cc-head-meta" },
    "v" + window.betterncm.chromaticCloudVersion + " · 插件管理"))
  head.appendChild(headText)
  const headActions = el("div", { class: "cc-head-actions" })
  sizeBtn = el("button", { class: "cc-win-val" }, "420 × 560")
  sizeBtn.title = "点击恢复默认尺寸"
  sizeBtn.onclick = resetRect
  maxBtn = el("button", { class: "cc-win-btn", "aria-label": "最大化" }, "□")
  maxBtn.onclick = () => setMaximized(!restoreRect)
  headActions.appendChild(sizeBtn)
  headActions.appendChild(maxBtn)
  head.appendChild(headActions)
  const close = el("button", { class: "cc-close", "aria-label": "关闭" }, "×")
  close.onclick = () => panel.classList.remove("cc-open")
  head.appendChild(close)
  head.addEventListener("pointerdown", e => beginDrag(e, "move", ""))
  head.addEventListener("dblclick", e => {
    if (e.target.closest && e.target.closest("button")) return
    setMaximized(!restoreRect)
  })
  panel.appendChild(head)

  for (const dir of ["n", "s", "e", "w", "nw", "ne", "sw", "se"]) {
    const grip = el("div", { class: "cc-resize cc-resize-" + dir, "data-cc-dir": dir })
    grip.addEventListener("pointerdown", e => beginDrag(e, "resize", dir))
    panel.appendChild(grip)
  }

  const tabs = el("div", { class: "cc-tabs" })
  for (const [key, text] of [["plugins", "已安装插件"], ["sources", "插件源"]]) {
    const t = el("button", { class: "cc-tab", "data-cc-tab": key }, text)
    t.onclick = () => { currentTab = key; renderSourcesOrPlugins() }
    tabs.appendChild(t)
  }
  panel.appendChild(tabs)

  body = el("div", { class: "cc-body" })
  panel.appendChild(body)
  applyRect()

  const foot = el("div", { class: "cc-foot" })
  foot.appendChild(el("span", {}, "BetterNCM 兼容层 " + window.betterncm.version))
  const reload = el("button", { class: "cc-btn cc-quiet" }, "重新加载页面")
  reload.onclick = () => location.reload()
  foot.appendChild(reload)
  panel.appendChild(foot)

  badge.onclick = () => {
    const open = panel.classList.toggle("cc-open")
    if (open) renderSourcesOrPlugins()
  }

  document.body.appendChild(badge)
  document.body.appendChild(panel)
  renderSourcesOrPlugins()
  positionBadge()
  if (window.requestAnimationFrame) window.requestAnimationFrame(positionBadge)
  setTimeout(positionBadge, 400)
  window.addEventListener("resize", onWindowResize)
  startVinylWatch()
})

function onWindowResize() {
  positionBadge()
  if (restoreRect) rect = { x: 8, y: 8, w: viewW() - 16, h: viewH() - 16 }
  applyRect()
}

plugin.onUnload(function () {
  endDrag()
  window.removeEventListener("resize", onWindowResize)
  stopVinylWatch()
  document.documentElement.removeAttribute("data-cc-badge-on")
  ;["--cc-badge-x", "--cc-badge-y", "--cc-badge-size"].forEach(k =>
    document.documentElement.style.removeProperty(k))
  if (badge) badge.remove()
  if (panel) panel.remove()
  badge = null
  panel = null
})
