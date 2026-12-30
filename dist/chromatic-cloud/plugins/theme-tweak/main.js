// Theme Tweak: live accent color & sidebar translucency via plugin.onConfig.
const CC_THEME_COLOR_KEY = "cc-theme-accent"
const CC_THEME_BLUR_KEY = "cc-theme-blur"

function hexToRgba(hex, alpha) {
  const h = hex.replace("#", "")
  const full = h.length === 3 ? h.split("").map(c => c + c).join("") : h
  const n = parseInt(full, 16)
  if (isNaN(n)) return hex
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

function darken(hex, factor) {
  const h = hex.replace("#", "")
  const full = h.length === 3 ? h.split("").map(c => c + c).join("") : h
  const n = parseInt(full, 16)
  if (isNaN(n)) return hex
  const r = Math.round(((n >> 16) & 255) * factor)
  const g = Math.round(((n >> 8) & 255) * factor)
  const b = Math.round((n & 255) * factor)
  return "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("")
}

function apply() {
  let accent = "#10b981"
  let blur = 12
  try {
    accent = localStorage.getItem(CC_THEME_COLOR_KEY) || accent
    blur = Number(localStorage.getItem(CC_THEME_BLUR_KEY) || blur)
  } catch (e) {}

  document.documentElement.style.setProperty("--cc-accent", accent)
  let style = document.getElementById("cc-theme-tweak-style")
  if (!style) {
    style = document.createElement("style")
    style.id = "cc-theme-tweak-style"
    document.head.appendChild(style)
  }
  style.textContent = `
    [data-cc-badge] {
      background: linear-gradient(135deg, ${accent} 0%, ${darken(accent, 0.72)} 72%, #0ea5e9 130%);
      border-color: ${hexToRgba(accent, 0.75)};
      box-shadow: 0 2px 10px ${hexToRgba(accent, 0.42)}, inset 0 1px 0 rgba(255, 255, 255, 0.38);
    }
    [data-cc-badge]:hover { box-shadow: 0 3px 16px ${hexToRgba(accent, 0.62)}, inset 0 1px 0 rgba(255, 255, 255, 0.45); }
    [data-cc-panel] .cc-tab.cc-active {
      background: ${hexToRgba(accent, 0.22)};
      border-color: ${hexToRgba(accent, 0.5)};
    }
    [data-cc-panel] .cc-card-title span:last-child,
    [data-cc-panel] .cc-url { color: ${accent}; }
    .m-nav, .g-nav, header, [class*="sidebar"] {
      backdrop-filter: blur(${blur}px) !important;
    }
  `
}

plugin.onLoad(apply)

plugin.onConfig(function () {
  const box = document.createElement("div")
  let accent = "#10b981"
  let blur = 12
  try {
    accent = localStorage.getItem(CC_THEME_COLOR_KEY) || accent
    blur = Number(localStorage.getItem(CC_THEME_BLUR_KEY) || blur)
  } catch (e) {}

  const row1 = document.createElement("label")
  const color = document.createElement("input")
  color.type = "color"
  color.value = accent
  color.oninput = () => {
    try { localStorage.setItem(CC_THEME_COLOR_KEY, color.value) } catch (e) {}
    apply()
  }
  row1.appendChild(color)
  row1.appendChild(document.createTextNode(" 强调色"))
  box.appendChild(row1)

  const row2 = document.createElement("label")
  const range = document.createElement("input")
  range.type = "range"
  range.min = "0"
  range.max = "30"
  range.value = String(blur)
  row2.appendChild(range)
  row2.appendChild(document.createTextNode(" 毛玻璃 " + blur + "px"))
  range.oninput = () => {
    row2.lastChild.textContent = " 毛玻璃 " + range.value + "px"
    try { localStorage.setItem(CC_THEME_BLUR_KEY, range.value) } catch (e) {}
    apply()
  }
  box.appendChild(row2)
  return box
})

plugin.onUnload(function () {
  const style = document.getElementById("cc-theme-tweak-style")
  if (style) style.remove()
  document.documentElement.style.removeProperty("--cc-accent")
})
