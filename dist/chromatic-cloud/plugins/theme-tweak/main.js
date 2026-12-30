// Theme Tweak: pick the panel accent lamp and the sidebar glass strength.
// Only the accent token is written; cc-core owns how it is used (focus rings, slider thumbs,
// checked boxes). No gradients, no filled tints.
const CC_THEME_COLOR_KEY = "cc-theme-accent"
const CC_THEME_BLUR_KEY = "cc-theme-blur"

// The five lamps from assets/icon.png, plus the neutral pearl.
const CC_ACCENTS = [
  ["#9cc9f2", "天青"],
  ["#a8e0c0", "薄荷"],
  ["#c3b8f0", "丁香"],
  ["#f7d27a", "琥珀"],
  ["#f5a9b8", "玫瑰"],
  ["#f3f5f8", "珍珠"]
]

function apply() {
  let accent = CC_ACCENTS[0][0]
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
    .m-nav, .g-nav, header, [class*="sidebar"] {
      -webkit-backdrop-filter: blur(${blur}px) !important;
      backdrop-filter: blur(${blur}px) !important;
    }
  `
}

plugin.onLoad(apply)

plugin.onConfig(function () {
  const box = document.createElement("div")
  box.className = "cc-skin-box"

  let accent = CC_ACCENTS[0][0]
  let blur = 12
  try {
    accent = localStorage.getItem(CC_THEME_COLOR_KEY) || accent
    blur = Number(localStorage.getItem(CC_THEME_BLUR_KEY) || blur)
  } catch (e) {}

  const group1 = document.createElement("div")
  group1.className = "cc-skin-group"
  group1.textContent = "强调色"
  box.appendChild(group1)

  const swatchRow = document.createElement("div")
  swatchRow.className = "cc-skin-row"
  swatchRow.style.flexWrap = "wrap"
  const swatches = document.createElement("div")
  swatches.style.display = "flex"
  swatches.style.flexWrap = "wrap"
  for (const [hex, name] of CC_ACCENTS) {
    const b = document.createElement("button")
    b.type = "button"
    b.title = name
    b.setAttribute("aria-label", name)
    b.style.cssText = "width:26px;height:26px;margin:0 8px 8px 0;padding:0;" +
      "border-radius:999px;border:1px solid rgba(255,255,255,0.16);" +
      "background:" + hex + ";cursor:pointer;"
    if (hex.toLowerCase() === String(accent).toLowerCase()) {
      b.style.boxShadow = "0 0 0 2px #080a0d, 0 0 0 3px " + hex
    }
    b.onclick = () => {
      try { localStorage.setItem(CC_THEME_COLOR_KEY, hex) } catch (e) {}
      apply()
      for (const other of swatches.children) other.style.boxShadow = ""
      b.style.boxShadow = "0 0 0 2px #080a0d, 0 0 0 3px " + hex
    }
    swatches.appendChild(b)
  }
  swatchRow.appendChild(swatches)
  box.appendChild(swatchRow)

  const group2 = document.createElement("div")
  group2.className = "cc-skin-group"
  group2.textContent = "侧栏毛玻璃"
  box.appendChild(group2)

  const row = document.createElement("label")
  row.className = "cc-skin-row"
  const label = document.createElement("span")
  label.textContent = "模糊"
  const range = document.createElement("input")
  range.type = "range"
  range.min = "0"
  range.max = "30"
  range.value = String(blur)
  const val = document.createElement("span")
  val.className = "cc-skin-val"
  val.textContent = blur + "px"
  range.oninput = () => {
    val.textContent = range.value + "px"
    try { localStorage.setItem(CC_THEME_BLUR_KEY, range.value) } catch (e) {}
    apply()
  }
  row.appendChild(label)
  row.appendChild(range)
  row.appendChild(val)
  box.appendChild(row)

  box.appendChild(Object.assign(document.createElement("div"), {
    className: "cc-skin-note",
    textContent: "强调色只用于焦点环、滑块与勾选框，不会给面板或行整体上色。"
  }))
  return box
})

plugin.onUnload(function () {
  const style = document.getElementById("cc-theme-tweak-style")
  if (style) style.remove()
  document.documentElement.style.removeProperty("--cc-accent")
})
