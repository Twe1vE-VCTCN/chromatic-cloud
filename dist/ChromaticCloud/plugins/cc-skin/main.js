// Chromatic Cloud Skin: custom local image/video background with
// Wallpaper Engine workshop scanning (see weScan* below).
const CC_SKIN_CONFIG_KEY = "cc-skin.config"
const CC_SKIN_DEFAULTS = {
  enabled: true,
  path: "",
  blur: 6,
  shade: 0.35,
  opacity: 1,
  fit: "cover",
  muted: true,
  glassBlur: 32,
  glassAlpha: 0.16,
  navAlpha: 0.42,
  lyricBlur: 20,
  lyricAlpha: 0.22,
  barGlass: "dark",
  navGlass: "dark",
  lyricGlass: "dark"
}
const IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i
const VIDEO_RE = /\.(mp4|webm|mov|mkv|ogg|ogv)$/i
const IMAGE_FILTER = "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.svg"
const VIDEO_FILTER = "*.webm;*.mp4;*.mov;*.mkv;*.ogg"

let cfg = Object.assign({}, CC_SKIN_DEFAULTS)
let layer = null
let shade = null
let media = null
let mountedUrl = ""
let statusText = ""
let statusIsError = false
let statusListeners = []

// ---- Wallpaper Engine workshop scanning ----
// Scans Steam workshop content for app id 431960 (Wallpaper Engine) and
// parses each item's project.json, the same approach mayflyTheme documents:
// steamapps/workshop/content/431960/<id>/project.json gives
// { title, type: "video"|"scene"|"web", file, preview }.
const WE_APP_ID = "431960"
const WE_LIST_KEY = "cc-skin.we.list"
const WE_ROOTS_KEY = "cc-skin.we.roots"
const WE_STAMP_KEY = "cc-skin.we.stamps"
const WE_TIME_KEY = "cc-skin.we.scannedAt"
const WE_FILTER_KEY = "cc-skin.we.onlySupported"
const weMountCache = new Map()
let weOnlySupported = (() => {
  try { return localStorage.getItem(WE_FILTER_KEY) === "1" } catch (e) { return false }
})()
function weSaveOnlySupported(v) {
  weOnlySupported = !!v
  try { localStorage.setItem(WE_FILTER_KEY, v ? "1" : "0") } catch (e) {}
}

function cloneDefaults() {
  return Object.assign({}, CC_SKIN_DEFAULTS)
}

function sanitize(raw) {
  const out = cloneDefaults()
  if (!raw || typeof raw !== "object") return out
  if (typeof raw.enabled === "boolean") out.enabled = raw.enabled
  if (typeof raw.path === "string") out.path = raw.path.trim()
  if (raw.blur !== undefined) out.blur = Math.max(0, Math.min(30, Number(raw.blur) || 0))
  if (raw.shade !== undefined) out.shade = Math.max(0, Math.min(0.9, Number(raw.shade) || 0))
  if (raw.opacity !== undefined) out.opacity = Math.max(0.1, Math.min(1, Number(raw.opacity) || 1))
  if (raw.fit === "cover" || raw.fit === "contain") out.fit = raw.fit
  if (typeof raw.muted === "boolean") out.muted = raw.muted
  if (raw.glassBlur !== undefined) out.glassBlur = Math.max(0, Math.min(48, Number(raw.glassBlur) || 0))
  if (raw.glassAlpha !== undefined) out.glassAlpha = Math.max(0.05, Math.min(0.7, Number(raw.glassAlpha) || 0.16))
  if (raw.navAlpha !== undefined) out.navAlpha = Math.max(0.1, Math.min(0.95, Number(raw.navAlpha) || 0.42))
  if (raw.lyricBlur !== undefined) out.lyricBlur = Math.max(0, Math.min(48, Number(raw.lyricBlur) || 0))
  if (raw.lyricAlpha !== undefined) out.lyricAlpha = Math.max(0.05, Math.min(0.7, Number(raw.lyricAlpha) || 0.22))
  if (raw.barGlass === "dark" || raw.barGlass === "light") out.barGlass = raw.barGlass
  if (raw.navGlass === "dark" || raw.navGlass === "light") out.navGlass = raw.navGlass
  if (raw.lyricGlass === "dark" || raw.lyricGlass === "light") out.lyricGlass = raw.lyricGlass
  return out
}

// betterncm_config.json uses a minimal parser that does not unescape quotes,
// so persist percent-encoded JSON (only [A-Za-z0-9_.-%] characters).
function encodeConfig(obj) {
  return encodeURIComponent(JSON.stringify(obj))
}

function decodeConfig(raw) {
  if (!raw) return null
  const text = raw.charAt(0) === "{" ? raw : decodeURIComponent(raw)
  return sanitize(JSON.parse(text))
}

function loadConfig() {
  let raw = ""
  try {
    if (window.betterncm_native && window.betterncm_native.app) {
      raw = window.betterncm_native.app.readConfig(CC_SKIN_CONFIG_KEY, "")
    }
  } catch (e) {}
  if (!raw) {
    try { raw = localStorage.getItem(CC_SKIN_CONFIG_KEY) || "" } catch (e) {}
  }
  try {
    cfg = decodeConfig(raw) || cloneDefaults()
  } catch (e) {
    cfg = cloneDefaults()
  }
}

function saveConfig() {
  const text = encodeConfig(cfg)
  try {
    if (window.betterncm_native && window.betterncm_native.app) {
      window.betterncm_native.app.writeConfig(CC_SKIN_CONFIG_KEY, text)
    } else if (window.betterncm && window.betterncm.app) {
      window.betterncm.app.writeConfig(CC_SKIN_CONFIG_KEY, text)
    }
  } catch (e) {}
  try { localStorage.setItem(CC_SKIN_CONFIG_KEY, text) } catch (e) {}
}

function setStatus(text, isError) {
  statusText = text || ""
  statusIsError = !!isError
  statusListeners.forEach(fn => {
    try { fn(statusText, statusIsError) } catch (e) {}
  })
}

function onStatus(fn) {
  statusListeners.push(fn)
  fn(statusText, statusIsError)
  return () => {
    statusListeners = statusListeners.filter(x => x !== fn)
  }
}

function isVideo(path) {
  return VIDEO_RE.test(path || "")
}

function isSupported(path) {
  return IMAGE_RE.test(path || "") || VIDEO_RE.test(path || "")
}

function ensureLayer() {
  if (layer && layer.isConnected) return layer
  layer = document.createElement("div")
  layer.setAttribute("data-cc-skin-layer", "1")
  shade = document.createElement("div")
  shade.setAttribute("data-cc-skin-shade", "1")
  layer.appendChild(shade)
  document.body.insertBefore(layer, document.body.firstChild)
  return layer
}

function applyVars() {
  // Set on :root so the fixed playback bar (a sibling of the background layer)
  // inherits the acrylic glass variables too.
  const root = document.documentElement
  const glassAlpha = cfg.glassAlpha == null ? 0.16 : cfg.glassAlpha
  const lyricAlpha = cfg.lyricAlpha == null ? 0.22 : cfg.lyricAlpha
  root.style.setProperty("--cc-skin-fit", cfg.fit || "cover")
  root.style.setProperty("--cc-skin-blur", (cfg.blur || 0) + "px")
  root.style.setProperty("--cc-skin-opacity", String(cfg.opacity == null ? 1 : cfg.opacity))
  root.style.setProperty("--cc-skin-shade", String(cfg.shade == null ? 0.35 : cfg.shade))
  root.style.setProperty("--cc-skin-glass-blur", (cfg.glassBlur == null ? 32 : cfg.glassBlur) + "px")
  // Black glass needs a deeper tint than white glass to read as "dark" over a
  // bright wallpaper (the raw slider value is too sheer on its own).
  root.style.setProperty("--cc-skin-glass-alpha", String(glassAlpha))
  root.style.setProperty("--cc-skin-glass-alpha-top", String(Math.min(1, glassAlpha + 0.08)))
  root.style.setProperty("--cc-skin-glass-alpha-dark", String(Math.min(0.95, glassAlpha + 0.26)))
  root.style.setProperty("--cc-skin-glass-alpha-light", String(Math.min(0.95, glassAlpha + 0.10)))
  root.style.setProperty("--cc-skin-glass-alpha-light-top", String(Math.min(1, glassAlpha + 0.18)))
  root.style.setProperty("--cc-skin-nav-alpha", String(cfg.navAlpha == null ? 0.42 : cfg.navAlpha))
  root.style.setProperty("--cc-skin-lyric-blur", (cfg.lyricBlur == null ? 20 : cfg.lyricBlur) + "px")
  root.style.setProperty("--cc-skin-lyric-alpha", String(lyricAlpha))
  root.style.setProperty("--cc-skin-lyric-alpha-top", String(Math.min(1, lyricAlpha + 0.10)))
  root.style.setProperty("--cc-skin-lyric-alpha-dark", String(Math.min(0.95, lyricAlpha + 0.22)))
  root.style.setProperty("--cc-skin-lyric-alpha-light", String(Math.min(0.95, lyricAlpha + 0.10)))
  // Glass tint direction (black glass / white glass), per surface.
  root.setAttribute("data-cc-glass-bar", cfg.barGlass === "light" ? "light" : "dark")
  root.setAttribute("data-cc-glass-nav", cfg.navGlass === "dark" ? "dark" : "light")
  root.setAttribute("data-cc-glass-lyric", cfg.lyricGlass === "light" ? "light" : "dark")
}

function clearMedia() {
  if (media) {
    try {
      if (media.tagName === "VIDEO") {
        media.pause()
        media.removeAttribute("src")
        media.load()
      }
    } catch (e) {}
    media.remove()
    media = null
  }
  mountedUrl = ""
}

function replaceMedia(node) {
  clearMedia()
  media = node
  layer.insertBefore(node, shade)
}

function mountMedia(url) {
  const video = isVideo(cfg.path)
  const node = document.createElement(video ? "video" : "img")
  node.setAttribute("data-cc-skin-media", "1")
  node.setAttribute("data-cc-skin-src", cfg.path)
  if (video) {
    node.autoplay = true
    node.loop = true
    node.muted = cfg.muted !== false
    node.playsInline = true
    node.setAttribute("playsinline", "")
    node.setAttribute("webkit-playsinline", "")
  }
  node.onerror = () => {
    setStatus("媒体加载/解码失败：图片推荐 PNG/JPG/WebP，视频推荐 WebM(VP9)；MP4 取决于客户端 CEF 编解码器", true)
  }
  node.onload = () => setStatus("")
  node.onloadeddata = () => setStatus("")
  replaceMedia(node)
  mountedUrl = url
  node.src = url
  if (video) {
    try {
      const p = node.play()
      if (p && typeof p.catch === "function") p.catch(() => {})
    } catch (e) {}
  }
}

function apply() {
  ensureLayer()
  applyVars()
  const active = !!cfg.enabled && !!cfg.path
  document.documentElement.setAttribute("data-cc-skin-on", active ? "1" : "0")
  document.body.setAttribute("data-cc-skin-on", active ? "1" : "0")

  if (!active) {
    clearMedia()
    setStatus("")
    return Promise.resolve(false)
  }
  if (!isSupported(cfg.path)) {
    clearMedia()
    setStatus("不支持的文件类型：" + cfg.path, true)
    return Promise.resolve(false)
  }
  if (!window.betterncm || !window.betterncm.fs) {
    setStatus("betterncm.fs 桥接不可用", true)
    return Promise.resolve(false)
  }

  return window.betterncm.fs.exists(cfg.path).then(exists => {
    if (!exists) {
      clearMedia()
      setStatus("背景文件不存在：" + cfg.path, true)
      return false
    }
    return window.betterncm.fs.mountFile(cfg.path).then(url => {
      if (!url) {
        setStatus("无法挂载背景文件：" + cfg.path, true)
        return false
      }
      mountMedia(url)
      return true
    })
  }).catch(err => {
    clearMedia()
    setStatus("读取背景失败：" + String(err), true)
    return false
  })
}

function setConfig(patch) {
  cfg = sanitize(Object.assign({}, cfg, patch || {}))
  saveConfig()
  return apply()
}

function chooseFile(kind) {
  if (!window.betterncm || !window.betterncm.app) {
    setStatus("文件选择桥接不可用", true)
    return Promise.resolve("")
  }
  const filter = kind === "video" ? VIDEO_FILTER : IMAGE_FILTER
  let initialDir = ""
  if (cfg.path) {
    const idx = Math.max(cfg.path.lastIndexOf("\\"), cfg.path.lastIndexOf("/"))
    if (idx > 0) initialDir = cfg.path.slice(0, idx)
  }
  return window.betterncm.app.openFileDialog(filter, initialDir).then(picked => {
    if (!picked) return ""
    return setConfig({ path: picked.trim(), enabled: true })
      .then(() => picked.trim())
  }).catch(err => {
    setStatus("选择文件失败：" + String(err), true)
    return ""
  })
}

// ---- Wallpaper Engine scan implementation ----

function weMountUrl(path) {
  if (!path) return Promise.resolve("")
  if (weMountCache.has(path)) return Promise.resolve(weMountCache.get(path))
  return window.betterncm.fs.mountFile(path).then(url => {
    if (url) weMountCache.set(path, url)
    return url || ""
  }).catch(() => "")
}

function weLoadList() {
  try {
    const list = JSON.parse(localStorage.getItem(WE_LIST_KEY) || "[]")
    return Array.isArray(list) ? list : []
  } catch (e) { return [] }
}

function weSaveList(list) {
  try { localStorage.setItem(WE_LIST_KEY, JSON.stringify(list.slice(0, 2000))) } catch (e) {}
}

function weLoadStamps() {
  try {
    const map = JSON.parse(localStorage.getItem(WE_STAMP_KEY) || "{}")
    return map && typeof map === "object" && !Array.isArray(map) ? map : {}
  } catch (e) { return {} }
}

function weSaveStamps(stamps) {
  try {
    const keys = Object.keys(stamps)
    if (keys.length > 2000) {
      const trimmed = {}
      for (const k of keys.slice(-2000)) trimmed[k] = stamps[k]
      stamps = trimmed
    }
    localStorage.setItem(WE_STAMP_KEY, JSON.stringify(stamps))
    localStorage.setItem(WE_TIME_KEY, String(Date.now()))
  } catch (e) {}
}

function weLastScanText() {
  try {
    const raw = Number(localStorage.getItem(WE_TIME_KEY) || "0")
    if (!raw) return ""
    const d = new Date(raw)
    const pad = n => (n < 10 ? "0" : "") + n
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes())
  } catch (e) { return "" }
}

function weLoadRoots() {
  try {
    const roots = JSON.parse(localStorage.getItem(WE_ROOTS_KEY) || "[]")
    return Array.isArray(roots) ? roots : []
  } catch (e) { return [] }
}

function weSaveRoots(roots) {
  try { localStorage.setItem(WE_ROOTS_KEY, JSON.stringify(roots.slice(0, 20))) } catch (e) {}
}

// libraryfolders.vdf is Valve's keyvalues format; every library shows up as
// "path" "C:\\Program Files (x86)\\Steam\\steamapps" style pairs.
function weVdfLibraries(text) {
  const out = []
  if (!text) return out
  const re = /"path"\s*"([^"]+)"/g
  let m
  while ((m = re.exec(text))) {
    const p = m[1].replace(/\\\\/g, "\\")
    if (p && out.indexOf(p) < 0) out.push(p)
  }
  return out
}

function weReadDir(path) {
  return window.betterncm.fs.readDirWithDetails(path).then(entries => {
    return Array.isArray(entries) ? entries : []
  }).catch(() => null)
}

// Probe every fixed-volume for the usual Steam install folders, then expand
// through steamapps/libraryfolders.vdf for libraries on other drives.
async function weDetectLibraries() {
  const roots = []
  const fs = window.betterncm.fs
  let disks = []
  try {
    const d = fs.getDisks
      ? await fs.getDisks()
      : (window.betterncm_native && window.betterncm_native.fs && window.betterncm_native.fs.getDisks
          ? window.betterncm_native.fs.getDisks() : null)
    if (Array.isArray(d)) disks = d.map(x => (x && x.disk) || x).filter(Boolean)
  } catch (e) {}
  if (!disks.length) disks = ["C:"]
  const candidates = []
  for (const disk of disks) {
    for (const sub of ["Program Files (x86)/Steam", "Program Files/Steam", "Steam"]) {
      candidates.push(disk.replace(/[\\/]+$/, "") + "/" + sub)
    }
  }
  for (const cand of candidates) {
    if (!(await weReadDir(cand + "/steamapps"))) continue
    if (roots.indexOf(cand) < 0) roots.push(cand)
    try {
      const text = await fs.readFileText(cand + "/steamapps/libraryfolders.vdf")
      for (const lib of weVdfLibraries(text)) {
        if (lib && roots.indexOf(lib) < 0) roots.push(lib)
      }
    } catch (e) {}
  }
  return roots
}

// Accepts the 431960 dir itself or any of its parent levels, so a user can
// paste "Steam", "steamapps", "workshop" or "content" too.
function weNormalizeRoot(input) {
  let p = String(input || "").trim().replace(/[\\/]+$/, "")
  if (!p) return ""
  const base = p.split(/[\\/]/).pop().toLowerCase()
  if (base === WE_APP_ID) return p
  if (base === "content") return p + "/" + WE_APP_ID
  if (base === "workshop") return p + "/content/" + WE_APP_ID
  if (base === "steamapps") return p + "/workshop/content/" + WE_APP_ID
  return p + "/steamapps/workshop/content/" + WE_APP_ID
}

// Scan one .../workshop/content/431960 directory into wallpaper entries.
async function weScanWorkshop(workshopRoot, oldStamps, cachedByDir) {
  const entries = await weReadDir(workshopRoot)
  if (!entries) return { error: "无法读取目录：" + workshopRoot }
  const items = entries.filter(x => x.type === "directory")
  const found = []
  const stamps = {}
  const fs = window.betterncm.fs
  const batch = 8
  for (let i = 0; i < items.length; i += batch) {
    const slice = items.slice(i, i + batch)
    const part = await Promise.all(slice.map(async item => {
      const dir = String(item.path).replace(/\\/g, "/")
      // One directory listing gives us project.json's size+mtime stamp and
      // every candidate preview file; no extra exists()/readDir round trips.
      let files = []
      try { files = (await fs.readDirWithDetails(dir)) || [] } catch (e) {}
      const pjFile = files.find(x => x.type === "file" &&
        String(x.name).toLowerCase() === "project.json")
      const stamp = pjFile ? (pjFile.size + ":" + pjFile.mtime) : "none"
      stamps[dir] = stamp
      const cached = cachedByDir && cachedByDir[dir]
      if (oldStamps && oldStamps[dir] === stamp && cached) return cached

      const entry = {
        id: dir,
        title: item.name,
        type: "",
        media: "",
        preview: "",
        supported: false
      }
      let pj = null
      if (pjFile) {
        try { pj = JSON.parse(await fs.readFileText(dir + "/project.json")) } catch (e) {}
      }
      if (pj && typeof pj.title === "string" && pj.title) entry.title = pj.title
      if (pj && typeof pj.type === "string") entry.type = pj.type
      if (pj && typeof pj.file === "string" && pj.file) {
        const media = dir + "/" + pj.file.replace(/^[\\/]+/, "").replace(/\\/g, "/")
        const kind = entry.type.toLowerCase()
        const looksVideo = VIDEO_RE.test(media)
        const looksImage = IMAGE_RE.test(media)
        if (looksVideo && (kind === "video" || !kind)) {
          entry.media = media
          entry.supported = true
        } else if (looksImage && (kind === "image" || !kind)) {
          entry.media = media
          entry.supported = true
        }
      }
      // Preview: project.json's field, then the conventional preview.jpg,
      // then the first image file in the item directory.
      const byName = {}
      for (const f of files) {
        if (f.type === "file") byName[String(f.name).toLowerCase()] = String(f.path).replace(/\\/g, "/")
      }
      const tryNames = []
      if (pj && typeof pj.preview === "string" && pj.preview) {
        tryNames.push(pj.preview.replace(/\\/g, "/").replace(/^[\\/]+/, ""))
      }
      tryNames.push("preview.jpg")
      for (const name of tryNames) {
        const hit = byName[name.toLowerCase()]
        if (hit) { entry.preview = hit; break }
      }
      if (!entry.preview) {
        const img = files.find(x => x.type === "file" && IMAGE_RE.test(x.name))
        if (img) entry.preview = String(img.path).replace(/\\/g, "/")
      }
      return entry
    }))
    for (const entry of part) found.push(entry)
  }
  return { items: found, stamps: stamps }
}

let weScanning = false

async function weScan(manualRoot, onProgress) {
  if (weScanning) return []
  weScanning = true
  try {
    const roots = []
    const manual = weNormalizeRoot(manualRoot)
    if (manual) roots.push(manual)
    for (const lib of await weDetectLibraries()) {
      const p = lib.replace(/[\\/]+$/, "") + "/steamapps/workshop/content/" + WE_APP_ID
      if (roots.indexOf(p) < 0) roots.push(p)
    }
    for (const saved of weLoadRoots()) {
      if (roots.indexOf(saved) < 0) roots.push(saved)
    }
    if (manual && weLoadRoots().indexOf(manual) < 0) {
      weSaveRoots(weLoadRoots().concat(manual))
    }
    const list = []
    const seen = {}
    const nextStamps = {}
    const oldStamps = weLoadStamps()
    const cachedByDir = {}
    for (const it of weLoadList()) cachedByDir[it.id] = it
    for (const root of roots) {
      if (onProgress) { try { onProgress(root) } catch (e) {} }
      const res = await weScanWorkshop(root, oldStamps, cachedByDir)
      Object.assign(nextStamps, res.stamps || {})
      for (const it of res.items || []) {
        if (!seen[it.id]) { seen[it.id] = 1; list.push(it) }
      }
    }
    weSaveList(list)
    weSaveStamps(nextStamps)
    return list
  } finally {
    weScanning = false
  }
}

function el(tag, attrs, text) {
  const node = document.createElement(tag)
  if (attrs) for (const k in attrs) node.setAttribute(k, attrs[k])
  if (text !== undefined) node.textContent = text
  return node
}

function sliderRow(label, min, max, step, value, format, onChange) {
  const row = el("div", { class: "cc-skin-row" })
  row.appendChild(el("span", {}, label))
  const input = document.createElement("input")
  input.type = "range"
  input.min = String(min)
  input.max = String(max)
  input.step = String(step)
  input.value = String(value)
  const val = el("span", { class: "cc-skin-val" }, format(value))
  input.oninput = () => {
    const n = Number(input.value)
    val.textContent = format(n)
    onChange(n)
  }
  row.appendChild(input)
  row.appendChild(val)
  return row
}

function checkRow(label, checked, onChange) {
  const row = el("label", { class: "cc-skin-row" })
  const cb = document.createElement("input")
  cb.type = "checkbox"
  cb.checked = !!checked
  cb.onchange = () => onChange(cb.checked)
  row.appendChild(cb)
  row.appendChild(el("span", {}, label))
  return row
}

function group(title) {
  return el("div", { class: "cc-skin-group" }, title)
}

function segRow(label, value, options, onChange) {
  const row = el("div", { class: "cc-skin-row" })
  row.appendChild(el("span", {}, label))
  const seg = el("div", { class: "cc-skin-seg" })
  const buttons = {}
  for (const opt of options) {
    const val = opt[0]
    const b = el("button", { type: "button" }, opt[1])
    b.onclick = () => {
      for (const k in buttons) buttons[k].classList.toggle("cc-on", k === val)
      onChange(val)
    }
    if (val === value) b.classList.add("cc-on")
    buttons[val] = b
    seg.appendChild(b)
  }
  row.appendChild(seg)
  return {
    row,
    setValue: v => {
      for (const k in buttons) buttons[k].classList.toggle("cc-on", k === v)
    }
  }
}

// While the vinyl detail page is on screen (display != none, including its
// slide-in/out transform), hide the home layers NetEase only hides after it
// adds body.vinyl-mode. Otherwise the translucent page shows the home page
// (and its header icons) through the background for a second or more.
let vinylOn = false
let vinylObserver = null
let vinylTimer = null
let vinylPending = false

// NetEase auto-hides the lyrics-page playback bar by collapsing the footer
// down to 2px. Our glass chrome (1px border, shadow, backdrop blur) would
// otherwise remain as a thin hairline at the bottom of the page, so tag the
// document while the bar is collapsed and let CSS drop the chrome.
let barEl = null
let barRO = null
let barCollapsed = false

function setBarCollapsed(v) {
  if (v === barCollapsed) return
  barCollapsed = v
  if (v) document.documentElement.setAttribute("data-cc-bar-collapsed", "1")
  else document.documentElement.removeAttribute("data-cc-bar-collapsed")
}

function measureBar() {
  if (!barEl) return
  const h = barEl.getBoundingClientRect().height
  setBarCollapsed(h <= 18)
}

function syncBarWatch() {
  let footer = null
  if (vinylOn) footer = document.querySelector("#vinyl-page-container .page-footer")
  if (footer !== barEl) {
    if (barRO) { barRO.disconnect(); barRO = null }
    barEl = footer
    if (footer && window.ResizeObserver) {
      barRO = new ResizeObserver(measureBar)
      barRO.observe(footer)
    }
  }
  if (!barEl) { setBarCollapsed(false); return }
  measureBar()
}

function releaseBarWatch() {
  if (barRO) { barRO.disconnect(); barRO = null }
  barEl = null
  barCollapsed = false
  document.documentElement.removeAttribute("data-cc-bar-collapsed")
}

function syncVinyl() {
  const vp = document.getElementById("vinyl-page-container")
  let on = false
  if (vp) {
    const cs = getComputedStyle(vp)
    on = cs.display !== "none" && cs.visibility !== "hidden"
  }
  if (on !== vinylOn) {
    vinylOn = on
    if (on) document.documentElement.setAttribute("data-cc-vinyl", "1")
    else document.documentElement.removeAttribute("data-cc-vinyl")
  }
  syncBarWatch()
}

function scheduleVinylSync() {
  if (vinylPending) return
  vinylPending = true
  const run = () => { vinylPending = false; syncVinyl() }
  if (window.requestAnimationFrame) window.requestAnimationFrame(run)
  else setTimeout(run, 16)
}

function startVinylWatch() {
  if (vinylObserver || vinylTimer) return
  syncVinyl()
  if (window.MutationObserver) {
    vinylObserver = new MutationObserver(scheduleVinylSync)
    vinylObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class"]
    })
  }
  vinylTimer = setInterval(syncVinyl, 250)
}

function stopVinylWatch() {
  if (vinylObserver) { vinylObserver.disconnect(); vinylObserver = null }
  if (vinylTimer) { clearInterval(vinylTimer); vinylTimer = null }
  releaseBarWatch()
  vinylOn = false
  vinylPending = false
  document.documentElement.removeAttribute("data-cc-vinyl")
}

function buildSettings(container) {
  const box = el("div", { class: "cc-skin-box" })

  const pathRow = el("div", { class: "cc-skin-path" })
  const refreshPath = () => {
    pathRow.textContent = cfg.path ? cfg.path : "未选择背景（使用客户端默认主题）"
  }
  refreshPath()
  box.appendChild(pathRow)

  const actions = el("div", { class: "cc-actions" })
  const imgBtn = el("button", { class: "cc-btn" }, "选择图片")
  imgBtn.onclick = () => chooseFile("image").then(refreshPath)
  const vidBtn = el("button", { class: "cc-btn" }, "选择视频")
  vidBtn.onclick = () => chooseFile("video").then(refreshPath)
  const clearBtn = el("button", { class: "cc-btn cc-quiet" }, "恢复默认")
  clearBtn.onclick = () => {
    setConfig({ path: "", enabled: true }).then(refreshPath)
  }
  actions.appendChild(imgBtn)
  actions.appendChild(vidBtn)
  actions.appendChild(clearBtn)
  box.appendChild(actions)

  // Wallpaper Engine workshop gallery: scan once, cached in localStorage,
  // click a card to use that wallpaper as the background.
  const weFilterBtn = el("button", { class: "cc-btn cc-we-filter" }, "只看可用")
  weFilterBtn.title = "一键隐藏场景/网页等不能直接用作背景的壁纸"
  weFilterBtn.onclick = () => {
    weSaveOnlySupported(!weOnlySupported)
    weRenderGrid()
  }
  const weGrid = el("div", { class: "cc-we-grid" })
  const weRenderGrid = () => {
    const all = weLoadList()
    const list = weOnlySupported ? all.filter(x => x.supported && x.media) : all
    const usable = all.filter(x => x.supported && x.media).length
    weFilterBtn.textContent = weOnlySupported
      ? "显示全部 (" + all.length + ")"
      : "只看可用 (" + usable + ")"
    weFilterBtn.classList.toggle("cc-on", weOnlySupported)
    weGrid.innerHTML = ""
    if (!list.length) {
      weGrid.appendChild(el("div", { class: "cc-skin-note" },
        all.length ? "没有可用壁纸：当前列表里都是场景/网页类，点击「显示全部」即可查看。"
          : "尚未扫描：点击「扫描壁纸」自动探测各磁盘的 Steam 创意工坊；自定义安装可粘贴 …\\steamapps\\workshop\\content\\431960 后再扫描。"))
      return
    }
    for (const item of list) {
      const active = item.supported && item.media === cfg.path
      const card = el("div", {
        class: "cc-we-card" + (active ? " cc-we-active" : "") + (item.supported ? "" : " cc-we-off")
      })
      const thumb = el("div", { class: "cc-we-thumb" })
      if (item.preview) {
        const img = document.createElement("img")
        img.loading = "lazy"
        img.alt = item.title
        weMountUrl(item.preview).then(url => { if (url) img.src = url })
        thumb.appendChild(img)
      } else {
        thumb.appendChild(el("div", { class: "cc-we-noimg" }, "无预览"))
      }
      card.appendChild(thumb)
      card.appendChild(el("div", { class: "cc-we-title", title: item.title }, item.title))
      card.appendChild(el("div", { class: "cc-we-type" },
        (item.type || "未知") + (item.supported ? "" : " · 暂不支持")))
      card.onclick = () => {
        if (!item.supported || !item.media) {
          setStatus("「" + item.title + "」是" + (item.type || "未知") + "类型，不能直接用作背景", true)
          return
        }
        setStatus("正在应用：" + item.title)
        setConfig({ path: item.media, enabled: true }).then(refreshPath)
      }
      weGrid.appendChild(card)
    }
  }

  const weRow = el("div", { class: "cc-skin-row cc-we-row" })
  const weInput = document.createElement("input")
  weInput.type = "text"
  weInput.className = "cc-we-input"
  weInput.placeholder = "（可选）粘贴 …\\steamapps\\workshop\\content\\431960"
  const weBtn = el("button", { class: "cc-btn" }, "扫描壁纸")
  const weMeta = el("div", { class: "cc-skin-note" })
  const updateWeMeta = extra => {
    const t = weLastScanText()
    const base = t
      ? "上次扫描：" + t + " · 缓存 " + weLoadList().length + " 项"
      : "尚未扫描 · 扫描结果本地缓存，未变动的壁纸会跳过重复解析"
    weMeta.textContent = extra ? base + " · " + extra : base
  }
  weBtn.onclick = () => {
    weBtn.disabled = true
    weBtn.textContent = "扫描中…"
    const started = Date.now()
    weScan(weInput.value, root => setStatus("正在扫描：" + root))
      .then(list => {
        weBtn.disabled = false
        weBtn.textContent = "扫描壁纸"
        const usable = list.filter(x => x.supported).length
        const secs = ((Date.now() - started) / 1000).toFixed(1)
        setStatus(list.length
          ? "扫描完成：共 " + list.length + " 个壁纸，可用 " + usable + " 个（" + secs + " 秒）"
          : "未找到 Wallpaper Engine 壁纸", list.length === 0)
        updateWeMeta("本次 " + secs + " 秒")
        weRenderGrid()
      })
      .catch(err => {
        weBtn.disabled = false
        weBtn.textContent = "扫描壁纸"
        setStatus("扫描失败：" + String(err), true)
      })
  }
  weRow.appendChild(weInput)
  weRow.appendChild(weFilterBtn)
  weRow.appendChild(weBtn)

  box.appendChild(group("Wallpaper Engine"))
  box.appendChild(weMeta)
  box.appendChild(weRow)
  box.appendChild(weGrid)
  updateWeMeta()
  weRenderGrid()
  box.appendChild(el("div", { class: "cc-skin-note" },
    "点击卡片把该壁纸设为网易云背景（视频自动静音循环）；场景/网页类壁纸无法直接使用。"))

  const status = el("div", { class: "cc-skin-note" })
  const off = onStatus((text, isError) => {
    status.textContent = text
    status.className = text ? (isError ? "cc-skin-err" : "cc-skin-note") : "cc-skin-note"
  })
  // Container is rebuilt on every settings open; drop the previous listener.
  const prev = container.__ccSkinOff
  if (prev) prev()
  container.__ccSkinOff = off

  box.appendChild(group("背景"))
  box.appendChild(checkRow("启用自定义背景", !!cfg.enabled, v => setConfig({ enabled: v })))
  box.appendChild(sliderRow("模糊", 0, 30, 1, cfg.blur, v => v + "px",
    v => setConfig({ blur: v })))
  box.appendChild(sliderRow("暗化", 0, 0.9, 0.05, cfg.shade,
    v => Math.round(v * 100) + "%", v => setConfig({ shade: v })))
  box.appendChild(sliderRow("不透明度", 0.1, 1, 0.05, cfg.opacity,
    v => Math.round(v * 100) + "%", v => setConfig({ opacity: v })))

  const fitRow = el("div", { class: "cc-skin-row" })
  fitRow.appendChild(el("span", {}, "填充方式"))
  const fit = document.createElement("select")
  for (const [val, label] of [["cover", "铺满裁切"], ["contain", "完整适应"]]) {
    const opt = document.createElement("option")
    opt.value = val
    opt.textContent = label
    fit.appendChild(opt)
  }
  fit.value = cfg.fit || "cover"
  fit.onchange = () => setConfig({ fit: fit.value })
  fitRow.appendChild(fit)
  box.appendChild(fitRow)
  box.appendChild(checkRow("视频静音循环播放", cfg.muted !== false, v => setConfig({ muted: v })))

  const glassOptions = [["dark", "黑玻璃"], ["light", "白玻璃"]]
  let allSeg, barSeg, navSeg, lyricSeg
  const refreshAllSeg = () => {
    const same = cfg.barGlass === cfg.navGlass && cfg.navGlass === cfg.lyricGlass
    allSeg.setValue(same ? cfg.barGlass : "")
  }

  box.appendChild(group("深浅模式"))
  const initialAll = (cfg.barGlass === cfg.navGlass && cfg.navGlass === cfg.lyricGlass) ? cfg.barGlass : ""
  allSeg = segRow("全部玻璃", initialAll, glassOptions, v => {
    barSeg.setValue(v)
    navSeg.setValue(v)
    lyricSeg.setValue(v)
    setConfig({ barGlass: v, navGlass: v, lyricGlass: v })
    refreshAllSeg()
  })
  box.appendChild(allSeg.row)
  box.appendChild(el("div", { class: "cc-skin-note" },
    "深浅指玻璃底色为黑还是白，不是不透明度；不透明度由各分区的滑块单独控制。"))

  box.appendChild(group("播放栏"))
  barSeg = segRow("玻璃色调", cfg.barGlass, glassOptions, v => {
    barSeg.setValue(v)
    setConfig({ barGlass: v })
    refreshAllSeg()
  })
  box.appendChild(barSeg.row)
  box.appendChild(sliderRow("模糊", 0, 48, 2, cfg.glassBlur == null ? 32 : cfg.glassBlur,
    v => v + "px", v => setConfig({ glassBlur: v })))
  box.appendChild(sliderRow("底色", 0.05, 0.7, 0.05,
    cfg.glassAlpha == null ? 0.16 : cfg.glassAlpha,
    v => Math.round(v * 100) + "%", v => setConfig({ glassAlpha: v })))

  box.appendChild(group("侧栏与搜索框"))
  navSeg = segRow("玻璃色调", cfg.navGlass, glassOptions, v => {
    navSeg.setValue(v)
    setConfig({ navGlass: v })
    refreshAllSeg()
  })
  box.appendChild(navSeg.row)
  box.appendChild(sliderRow("不透明度", 0.1, 0.95, 0.05,
    cfg.navAlpha == null ? 0.42 : cfg.navAlpha,
    v => Math.round(v * 100) + "%", v => setConfig({ navAlpha: v })))

  box.appendChild(group("歌词页"))
  lyricSeg = segRow("玻璃色调", cfg.lyricGlass, glassOptions, v => {
    lyricSeg.setValue(v)
    setConfig({ lyricGlass: v })
    refreshAllSeg()
  })
  box.appendChild(lyricSeg.row)
  box.appendChild(sliderRow("模糊", 0, 48, 2, cfg.lyricBlur == null ? 20 : cfg.lyricBlur,
    v => v + "px", v => setConfig({ lyricBlur: v })))
  box.appendChild(sliderRow("底色", 0.05, 0.7, 0.05,
    cfg.lyricAlpha == null ? 0.22 : cfg.lyricAlpha,
    v => Math.round(v * 100) + "%", v => setConfig({ lyricAlpha: v })))

  box.appendChild(status)
  box.appendChild(el("div", { class: "cc-skin-note" },
    "视频建议使用 WebM(VP9)；MP4 能否解码取决于客户端内置编解码器（网易云可播 MV，一般没问题）。仅覆盖网页内容区，原生标题栏不变。"))

  container.appendChild(box)
}

window.__ccSkin = {
  getConfig: () => Object.assign({}, cfg),
  setConfig,
  apply,
  chooseFile,
  scanWallpaperEngine: weScan,
  getWallpapers: weLoadList
}

plugin.onLoad(function () {
  loadConfig()
  apply()
  startVinylWatch()
})

plugin.onConfig(function ({ container }) {
  buildSettings(container || document.createElement("div"))
})

plugin.onUnload(function () {
  clearMedia()
  stopVinylWatch()
  document.documentElement.setAttribute("data-cc-skin-on", "0")
  document.body.setAttribute("data-cc-skin-on", "0")
  document.documentElement.removeAttribute("data-cc-glass-bar")
  document.documentElement.removeAttribute("data-cc-glass-nav")
  document.documentElement.removeAttribute("data-cc-glass-lyric")
  if (layer) layer.remove()
  layer = null
  shade = null
  statusListeners = []
})
