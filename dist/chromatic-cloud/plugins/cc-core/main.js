// Chromatic Cloud Core: badge + BetterNCM-style plugin manager panel.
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

function renderPlugins() {
  body.textContent = ""
  const plugins = (window.betterncm && window.betterncm.plugins) || []
  if (!plugins.length) {
    body.appendChild(el("div", { class: "cc-card-desc" }, "未发现插件，请在 plugins/ 目录放置 manifest.json"))
    return
  }
  for (const m of plugins) {
    const card = el("div", { class: "cc-card" })
    const title = el("div", { class: "cc-card-title" })
    title.appendChild(el("span", {}, m.name))
    title.appendChild(el("span", {}, "v" + (m.version || "0.0.0")))
    card.appendChild(title)
    card.appendChild(el("div", { class: "cc-card-meta" }, `by ${m.author || "unknown"} · ${m.type || "extension"} · ${m.slug}`))
    if (m.description) card.appendChild(el("div", { class: "cc-card-desc" }, m.description))

    const actions = el("div", { class: "cc-actions" })
    const configFn = window.__ccConfigFns && window.__ccConfigFns[m.slug]
    if (configFn) {
      const btn = el("button", { class: "cc-btn" }, "设置")
      btn.onclick = () => showConfig(m, configFn)
      actions.appendChild(btn)
    }
    const unloadBtn = el("button", { class: "cc-btn cc-danger" }, "本次会话停用")
    unloadBtn.onclick = () => {
      const p = window.loadedPlugins && window.loadedPlugins[m.slug]
      if (p && p.unload) p.unload()
      unloadBtn.textContent = "已停用"
      unloadBtn.disabled = true
    }
    actions.appendChild(unloadBtn)
    card.appendChild(actions)
    body.appendChild(card)
  }
}

function showConfig(manifest, configFn) {
  activeConfig = manifest.slug
  body.textContent = ""
  const card = el("div", { class: "cc-card" })
  card.appendChild(el("div", { class: "cc-card-title" }, manifest.name))
  const back = el("button", { class: "cc-btn" }, "← 返回插件列表")
  back.onclick = () => renderSourcesOrPlugins()
  card.appendChild(back)
  const box = el("div", { class: "cc-config" })
  try {
    const node = configFn({ container: box })
    if (node && node.nodeType === 1) box.appendChild(node)
  } catch (e) {
    box.appendChild(el("div", { class: "cc-card-desc" }, "设置界面加载失败：" + e))
  }
  card.appendChild(box)
  body.appendChild(card)
}

function renderSources() {
  body.textContent = ""
  const sources = (window.betterncm && window.betterncm.sources) || []
  const tip = el("div", { class: "cc-card-desc" },
    "兼容 BetterNCM 1.3.4 插件市场源列表；可下载 .plugin 包放入 %USERPROFILE%\\.chromatic\\cloudmusic.exe\\packages\\ 自动解压加载。")
  body.appendChild(tip)
  for (const s of sources) {
    const card = el("div", { class: "cc-card" })
    card.appendChild(el("div", { class: "cc-card-title" }, s.name))
    const a = el("a", { class: "cc-url", href: s.url, target: "_blank", rel: "noopener" }, s.url)
    card.appendChild(a)
    body.appendChild(card)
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

  badge = el("div", { "data-cc-badge": "1", role: "button", "aria-label": "Chromatic Cloud 插件管理" })
  badge.title = "Chromatic Cloud · 点击打开插件管理面板"
  document.documentElement.setAttribute("data-cc-badge-on", "1")
  applyLogo()

  panel = el("div", { "data-cc-panel": "1" })
  const head = el("div", { class: "cc-head" })
  const label = el("div", {}, "插件管理")
  label.appendChild(el("small", {}, "Chromatic Cloud v" + window.betterncm.chromaticCloudVersion))
  head.appendChild(label)
  const close = el("button", { class: "cc-close" }, "×")
  close.onclick = () => panel.classList.remove("cc-open")
  head.appendChild(close)
  panel.appendChild(head)

  const tabs = el("div", { class: "cc-tabs" })
  for (const [key, text] of [["plugins", "已安装插件"], ["sources", "插件源 (1.3.4)"]]) {
    const t = el("button", { class: "cc-tab", "data-cc-tab": key }, text)
    t.onclick = () => { currentTab = key; renderSourcesOrPlugins() }
    tabs.appendChild(t)
  }
  panel.appendChild(tabs)

  body = el("div", { class: "cc-body" })
  panel.appendChild(body)

  const foot = el("div", { class: "cc-foot" })
  foot.appendChild(el("span", {}, "BetterNCM 兼容层 " + window.betterncm.version))
  const reload = el("button", { class: "cc-btn" }, "重新加载页面")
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
})

plugin.onUnload(function () {
  window.removeEventListener("resize", positionBadge)
  document.documentElement.removeAttribute("data-cc-badge-on")
  ;["--cc-badge-x", "--cc-badge-y", "--cc-badge-size"].forEach(k =>
    document.documentElement.style.removeProperty(k))
  if (badge) badge.remove()
  if (panel) panel.remove()
  badge = null
  panel = null
})
