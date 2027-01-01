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

// Panel zoom (applies to every settings page, including cc-skin).
// CEF 72 supports CSS zoom; keep it on the scrollable body and widen the
// panel shell in step so the head/close button stay at a constant size.
const ZOOM_KEY = "cc-panel-zoom"
const ZOOM_STEPS = [1, 1.25, 1.5, 1.75, 2]
let panelZoom = 1
let zoomLabel = null
let zoomOutBtn = null
let zoomInBtn = null

function loadZoom() {
  try {
    const v = Number(localStorage.getItem(ZOOM_KEY))
    if (v >= ZOOM_STEPS[0] && v <= ZOOM_STEPS[ZOOM_STEPS.length - 1]) panelZoom = v
  } catch (e) {}
}

function saveZoom() {
  try { localStorage.setItem(ZOOM_KEY, String(panelZoom)) } catch (e) {}
}

function applyZoom() {
  if (!panel || !body) return
  panel.style.setProperty("--cc-panel-zoom", String(panelZoom))
  if (zoomLabel) zoomLabel.textContent = Math.round(panelZoom * 100) + "%"
  if (zoomOutBtn) zoomOutBtn.disabled = panelZoom <= ZOOM_STEPS[0]
  if (zoomInBtn) zoomInBtn.disabled = panelZoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]
}

function stepZoom(delta) {
  let idx = 0
  for (let i = 0; i < ZOOM_STEPS.length; i++) {
    if (Math.abs(ZOOM_STEPS[i] - panelZoom) < 0.001) { idx = i; break }
    if (ZOOM_STEPS[i] < panelZoom) idx = i
  }
  const next = Math.max(0, Math.min(ZOOM_STEPS.length - 1, idx + delta))
  panelZoom = ZOOM_STEPS[next]
  saveZoom()
  applyZoom()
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

// BetterNCM 1.x hands plugins an onConfig(tools) object whose makeBtn/makeInput
// return DOM nodes; the legacy Chromatic Cloud convention ({ container }) is
// still supported because tools.container points at the same box.
function configTools(box) {
  return {
    container: box,
    makeBtn: ccMakeBtn,
    makeInput: ccMakeInput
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
    r.appendChild(a)
    body.appendChild(r)
  }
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

  loadZoom()
  badge = el("div", { "data-cc-badge": "1", role: "button", "aria-label": "Chromatic Cloud 插件管理" })
  badge.title = "Chromatic Cloud · 点击打开插件管理面板"
  document.documentElement.setAttribute("data-cc-badge-on", "1")
  applyLogo()

  panel = el("div", { "data-cc-panel": "1" })
  const head = el("div", { class: "cc-head" })
  const headText = el("div", {})
  headText.appendChild(el("div", { class: "cc-head-title" }, "Chromatic Cloud"))
  headText.appendChild(el("div", { class: "cc-head-meta" },
    "v" + window.betterncm.chromaticCloudVersion + " · 插件管理"))
  head.appendChild(headText)
  const headActions = el("div", { class: "cc-head-actions" })
  zoomOutBtn = el("button", { class: "cc-zoom-btn", "aria-label": "缩小面板" }, "−")
  zoomOutBtn.title = "缩小面板"
  zoomOutBtn.onclick = () => stepZoom(-1)
  zoomLabel = el("button", { class: "cc-zoom-val", title: "点击恢复 100%" }, "100%")
  zoomLabel.onclick = () => { panelZoom = 1; saveZoom(); applyZoom() }
  zoomInBtn = el("button", { class: "cc-zoom-btn", "aria-label": "放大面板" }, "+")
  zoomInBtn.title = "放大面板"
  zoomInBtn.onclick = () => stepZoom(1)
  headActions.appendChild(zoomOutBtn)
  headActions.appendChild(zoomLabel)
  headActions.appendChild(zoomInBtn)
  head.appendChild(headActions)
  const close = el("button", { class: "cc-close", "aria-label": "关闭" }, "×")
  close.onclick = () => panel.classList.remove("cc-open")
  head.appendChild(close)
  panel.appendChild(head)

  const tabs = el("div", { class: "cc-tabs" })
  for (const [key, text] of [["plugins", "已安装插件"], ["sources", "插件源"]]) {
    const t = el("button", { class: "cc-tab", "data-cc-tab": key }, text)
    t.onclick = () => { currentTab = key; renderSourcesOrPlugins() }
    tabs.appendChild(t)
  }
  panel.appendChild(tabs)

  body = el("div", { class: "cc-body" })
  panel.appendChild(body)
  applyZoom()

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
  window.addEventListener("resize", positionBadge)
  startVinylWatch()
})

plugin.onUnload(function () {
  window.removeEventListener("resize", positionBadge)
  stopVinylWatch()
  document.documentElement.removeAttribute("data-cc-badge-on")
  ;["--cc-badge-x", "--cc-badge-y", "--cc-badge-size"].forEach(k =>
    document.documentElement.style.removeProperty(k))
  if (badge) badge.remove()
  if (panel) panel.remove()
  badge = null
  panel = null
})
