// Chromatic Cloud compatibility build of Ark Theme.
// The upstream version registers its stylesheet through StyleSnippet's
// React editor API, which never renders in this host. Instead we compile
// theme.less directly with the Less compiler bundled by StyleSnippet
// (exposed as window.less) and inject the result as a plain stylesheet.
// The "optimize bottom bar" toggle of upstream targets a
// RefinedNowPlaying settings element that does not exist on NCM 3.1.46,
// so that part is intentionally dropped.
plugin.onLoad(async function () {
  try {
    if (document.getElementById("ark-theme-css")) return;
    let lessReady = false;
    for (let i = 0; i < 100; i++) {
      if (window.less && typeof window.less.render === "function") { lessReady = true; break; }
      await new Promise(function (r) { setTimeout(r, 200); });
    }
    if (!lessReady) throw new Error("window.less is unavailable - install the StyleSnippet plugin (it bundles the Less compiler)");
    const path = String(this.pluginPath || "").replace(/[\\/]+$/, "");
    const src = betterncm_native.fs.readFileText(path + "/theme.less");
    const compiled = await window.less.render(src);
    const style = document.createElement("style");
    style.id = "ark-theme-css";
    style.textContent = compiled.css;
    document.head.appendChild(style);
    console.log("[ark-theme-cc] stylesheet injected,", compiled.css.length, "chars");
  } catch (err) {
    console.error("[ark-theme-cc]", err);
  }
});
