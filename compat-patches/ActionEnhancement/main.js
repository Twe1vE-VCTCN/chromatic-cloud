// Chromatic Cloud compatibility build of ActionEnhancement.
// Upstream binds to NCM v2 DOM (.j-vol, .cmd-icon-volume, React internals
// under __reactInternalInstance*) which no longer exists on NCM 3.1.46.
// NCM 3.1.46 already natively supports mouse-wheel volume on the volume
// control, so the wheel part of upstream is no longer needed here; this
// build keeps only a best-effort version of the right-click
// "copy current song id" helper.
(function () {
  // --- right click on the share button copies the current song id (best effort) ---
  document.addEventListener("contextmenu", function (e) {
    if (!e.target || typeof e.target.closest !== "function") return;
    if (!e.target.closest(".btn-share, span[aria-label=morefunctions]")) return;
    const holder = document.querySelector("[data-res-action=opencomment]") ||
      document.querySelector("[data-res-id]");
    const id = holder ? (holder.getAttribute("data-res-id") || holder.getAttribute("data-res-action") && holder.dataset && holder.dataset.resId) : null;
    if (!id) return;
    try { navigator.clipboard.writeText(id); } catch (err) { /* ignore */ }
    e.preventDefault();
  });
})();
