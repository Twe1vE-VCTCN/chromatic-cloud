// UI Cleaner: hide client update prompts and promotional banners only.
// Never touches playback, lyrics, VIP or copyrighted content.
const CC_UI_CLEANER_KEY = "cc-ui-cleaner-enabled"
let enabled = true
let observer = null
const hidden = new Set()

const UPDATE_RE = /^(立即更新|升级客户端|更新客户端|新版本可用|发现新版本|去更新|版本更新)/
const PROMO_HINT_RE = /(update|upgrade|promo|advert|banner|notice|toast|tip)/i

function shouldHide(node) {
  if (!node || node.nodeType !== 1 || !node.isConnected) return false
  if (hidden.has(node)) return false
  // Only short leaf-ish elements with an update/promo hint in class or id
  const text = (node.innerText || node.textContent || "").trim()
  if (!text || text.length > 60) return false
  if (!UPDATE_RE.test(text)) return false
  const hint = (node.className && typeof node.className === "string" ? node.className : "") +
    " " + (node.id || "")
  return PROMO_HINT_RE.test(hint) || node.children.length <= 2
}

function scan(root) {
  if (!enabled) return
  const targets = []
  if (root && root.nodeType === 1) targets.push(root)
  if (root && root.querySelectorAll) {
    root.querySelectorAll("div,span,section,aside").forEach(n => targets.push(n))
  }
  for (const n of targets) {
    if (shouldHide(n)) {
      n.dataset.ccCleanerHidden = "1"
      hidden.add(n)
    }
  }
}

function applyStyle() {
  let style = document.getElementById("cc-ui-cleaner-style")
  if (!style) {
    style = document.createElement("style")
    style.id = "cc-ui-cleaner-style"
    document.head.appendChild(style)
  }
  style.textContent = enabled
    ? '[data-cc-cleaner-hidden="1"]{display:none !important;}'
    : '[data-cc-cleaner-hidden="1"]{display:revert !important;}'
}

function setEnabled(next) {
  enabled = !!next
  applyStyle()
  if (enabled && !observer) startObserver()
  if (!enabled && observer) { observer.disconnect(); observer = null }
  try { localStorage.setItem(CC_UI_CLEANER_KEY, enabled ? "1" : "0") } catch (e) {}
}

function startObserver() {
  if (!window.MutationObserver) return
  observer = new MutationObserver(mutations => {
    for (const m of mutations) {
      for (const n of m.addedNodes) scan(n)
    }
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
}

plugin.onLoad(function () {
  try {
    const saved = localStorage.getItem(CC_UI_CLEANER_KEY)
    if (saved !== null) enabled = saved === "1"
  } catch (e) {}
  applyStyle()
  scan(document.body)
  if (enabled) startObserver()
})

plugin.onConfig(function () {
  const box = document.createElement("div")
  box.className = "cc-skin-box"

  const group = document.createElement("div")
  group.className = "cc-skin-group"
  group.textContent = "隐藏内容"
  box.appendChild(group)

  const label = document.createElement("label")
  label.className = "cc-skin-row"
  const cb = document.createElement("input")
  cb.type = "checkbox"
  cb.checked = enabled
  cb.onchange = () => setEnabled(cb.checked)
  const text = document.createElement("span")
  text.textContent = "客户端更新提示与推广横幅"
  label.appendChild(cb)
  label.appendChild(text)
  box.appendChild(label)

  const note = document.createElement("div")
  note.className = "cc-skin-note"
  note.textContent = "只隐藏更新提示与推广浮层，不改动播放、歌词、付费或版权内容。"
  box.appendChild(note)
  return box
})

plugin.onUnload(function () {
  if (observer) observer.disconnect()
  const style = document.getElementById("cc-ui-cleaner-style")
  if (style) style.remove()
  hidden.forEach(n => { delete n.dataset.ccCleanerHidden })
  hidden.clear()
})
