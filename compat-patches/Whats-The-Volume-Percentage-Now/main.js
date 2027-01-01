// Chromatic Cloud compatibility build of "What's The Volume Percentage Now?".
// Upstream waits for .m-player / .m-player-fm (NCM v2 player bars) which do
// not exist on NCM 3.1.46. This build shows the volume percentage in place
// of the volume icon while it is hovered, reading the live value from the
// VolumnSlider_* hover popover (input[type=range] aria-valuetext).
(function () {
  const STYLE = ".cmd-icon-Volume3{position:relative !important}" +
    ".cc-vol-percent{position:absolute;inset:0;display:none;align-items:center;" +
    "justify-content:center;font-size:11px;line-height:1;color:currentColor;" +
    "pointer-events:none;background:inherit}";

  function currentVolume() {
    const inputs = document.querySelectorAll("[class^=VolumnSlider_] input[type=range]");
    if (!inputs.length) return null;
    const inp = inputs[inputs.length - 1];
    const v = parseFloat(inp.getAttribute("aria-valuetext") || inp.value);
    if (isNaN(v)) return null;
    const max = parseFloat(inp.getAttribute("max")) || 100;
    return Math.round(v / max * 100);
  }

  plugin.onLoad(async function () {
    try {
      let icon = null;
      for (let i = 0; i < 100; i++) {
        icon = document.querySelector(".cmd-icon-Volume3");
        if (icon) break;
        await new Promise(function (r) { setTimeout(r, 400); });
      }
      if (!icon) throw new Error("no .cmd-icon-Volume3 found");

      const style = document.createElement("style");
      style.textContent = STYLE;
      document.head.appendChild(style);

      const pct = document.createElement("span");
      pct.className = "cc-vol-percent";
      icon.appendChild(pct);

      let timer = null;
      const show = function () {
        const v = currentVolume();
        if (v !== null) pct.textContent = v + "%";
        pct.style.display = "flex";
        icon.style.setProperty("visibility", "hidden");
        if (!timer) timer = setInterval(function () {
          const nv = currentVolume();
          if (nv !== null) pct.textContent = nv + "%";
        }, 250);
      };
      const hide = function () {
        pct.style.display = "none";
        icon.style.removeProperty("visibility");
        if (timer) { clearInterval(timer); timer = null; }
      };
      const host = icon.closest("button, .cmd-button, [role=button]") || icon;
      host.addEventListener("pointerenter", show);
      host.addEventListener("pointerleave", hide);
    } catch (err) {
      console.error("[vol-percent-cc]", err);
    }
  });
})();
