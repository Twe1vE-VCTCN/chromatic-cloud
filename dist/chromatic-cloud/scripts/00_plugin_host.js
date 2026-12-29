// Chromatic Cloud plugin host (runs in the QuickJS main-process script engine).
// Loads BetterNCM-compatible plugins from plugins/, plugins_dev/ and .plugin
// packages in packages/, then injects their startup scripts / injects.Main
// resources into the NetEase Cloud Music main document.
import { chrome, fs, infra } from "chromatic"

const CHROMATIC_CLOUD_VERSION = "0.2.0"
const BETTERNCM_COMPAT_VERSION = "1.3.4"

// Plugin market source list from BetterNCM 1.3.4 (commit e89db61, "换源").
const MARKET_SOURCES = [
  {
    name: "腾讯云热更新源 (默认)",
    url: "https://ganbei-hot-update-1258625969.file.myqcloud.com/betterncm-data/sources.json"
  },
  {
    name: "GitHub Packed Plugins (raw)",
    url: "https://raw.githubusercontent.com/BetterNCM/BetterNCM-Packed-Plugins/master/"
  },
  {
    name: "GitHub Packed Plugins",
    url: "https://github.com/BetterNCM/BetterNCM-Packed-Plugins/raw/master/"
  },
  {
    name: "GitCode 镜像源",
    url: "https://raw.gitcode.com/intensity/bncm-plugin-packed/raw/master/"
  },
  {
    name: "BetterNCM API",
    url: "https://betterncm.microblock.cc/api"
  }
]

// Runtime bootstrap injected into the CEF page before any plugin script.
// Provides the BetterNCM-compatible `betterncm`, `plugin` and `loadedPlugins`
// globals plus the plugin lifecycle (onLoad / onConfig / onAllPluginsLoaded).
const RUNTIME_BOOTSTRAP = String.raw`
;(function () {
  if (window.__ccRuntime) return;
  window.__ccRuntime = true;

  var manifests = __CC_MANIFESTS__;
  var sources = __CC_SOURCES__;
  var dataPath = __CC_DATA_PATH__;

  var onLoadFns = [];
  var onAllFns = [];
  var configFns = {};
  var unloadFns = {};

  window.loadedPlugins = {};
  window.betterncm = {
    version: "__CC_BNM_VERSION__",
    chromaticCloudVersion: "__CC_VERSION__",
    processType: "Renderer",
    plugins: manifests,
    sources: sources,
    app: {
      getDataPath: function () { return dataPath; },
      getVersion: function () { return "__CC_BNM_VERSION__"; }
    },
    fs: {
      // Full filesystem bridge is provided to host-side scripts via
      // import { fs } from "chromatic"; page plugins can use DOM APIs.
      readFile: function () { return Promise.reject(new Error("betterncm.fs is not available in-page yet; use host scripts")); },
      writeFile: function () { return Promise.reject(new Error("betterncm.fs is not available in-page yet; use host scripts")); }
    }
  };

  window.__ccCreatePlugin = function (slug) {
    var m = null;
    for (var i = 0; i < manifests.length; i++) {
      if (manifests[i].slug === slug || manifests[i].name === slug) { m = manifests[i]; break; }
    }
    if (!m) m = { name: slug, slug: slug, version: "0.0.0", author: "" };
    slug = m.slug;

    var p = window.loadedPlugins[slug];
    if (!p) {
      p = {
        manifest: m,
        name: m.name,
        slug: slug,
        version: m.version,
        author: m.author,
        description: m.description || "",
        mainPlugin: null,
        onLoad: function (fn) { onLoadFns.push({ slug: slug, fn: fn }); },
        onConfig: function (fn) { configFns[slug] = fn; },
        onAllPluginsLoaded: function (fn) { onAllFns.push({ slug: slug, fn: fn }); },
        onUnload: function (fn) { (unloadFns[slug] = unloadFns[slug] || []).push(fn); },
        unload: function () {
          var list = unloadFns[slug] || [];
          for (var j = 0; j < list.length; j++) {
            try { list[j].call(p); } catch (e) { console.error("[Chromatic Cloud] onUnload", slug, e); }
          }
          var nodes = document.querySelectorAll('[data-chromatic-plugin="' + slug + '"]');
          for (var k = 0; k < nodes.length; k++) nodes[k].remove();
        }
      };
      p.mainPlugin = p;
      window.loadedPlugins[slug] = p;
      window.loadedPlugins[m.name] = p;
    }
    return p;
  };

  window.plugin = window.__ccCreatePlugin("__global__");
  window.__ccConfigFns = configFns;

  var started = false;
  function start() {
    if (started) return;
    started = true;
    for (var i = 0; i < onLoadFns.length; i++) {
      var item = onLoadFns[i];
      try {
        item.fn.call(window.loadedPlugins[item.slug]);
      } catch (e) {
        console.error("[Chromatic Cloud] plugin.onLoad failed:", item.slug, e);
      }
    }
    for (var j = 0; j < onAllFns.length; j++) {
      try {
        onAllFns[j].fn.call(window.loadedPlugins[onAllFns[j].slug]);
      } catch (e) {
        console.error("[Chromatic Cloud] onAllPluginsLoaded failed:", e);
      }
    }
    window.dispatchEvent(new CustomEvent("chromatic-cloud:plugins-ready", { detail: manifests }));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    setTimeout(start, 0);
  }
})();
`

function join(...parts) {
  return parts.filter(Boolean).join("\\")
}

function read_json(path) {
  const raw = fs.read_text(path)
  if (!raw) return null
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ""))
  } catch (e) {
    infra.log("[Chromatic Cloud] Invalid JSON:", path, String(e))
    return null
  }
}

function slugify(name) {
  return String(name || "plugin")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "plugin"
}

// Extract .plugin ZIP archives (BetterNCM packaging) into plugins_runtime/.
function extract_packages(data_dir) {
  const pkg_dir = join(data_dir, "packages")
  const out_root = join(data_dir, "plugins_runtime")
  if (!fs.is_dir(pkg_dir)) return
  fs.create_dir(out_root)

  for (const name of fs.list(pkg_dir)) {
    if (!name.toLowerCase().endsWith(".plugin")) continue
    const zip_path = join(pkg_dir, name)
    const stem = name.slice(0, -7)
    const dest = join(out_root, stem)
    const size = fs.file_size(zip_path)
    const stamp_path = join(dest, ".cc-stamp")
    const stamp = fs.read_text(stamp_path)
    if (fs.is_dir(dest) && stamp === String(size)) continue

    fs.create_dir(dest)
    if (fs.extract_zip(zip_path, dest)) {
      fs.write_text(stamp_path, String(size))
      infra.log("[Chromatic Cloud] Extracted plugin package:", name)
    } else {
      infra.log("[Chromatic Cloud] Failed to extract package:", name)
    }
  }
}

function collect_resources(root, manifest) {
  const files = []

  if (manifest.startup_script) files.push({ file: manifest.startup_script })

  const injects = manifest.injects
  if (Array.isArray(injects)) {
    for (const item of injects) {
      if (typeof item === "string") files.push({ file: item })
      else if (item && item.file) files.push(item)
    }
  } else if (injects && typeof injects === "object") {
    // BetterNCM manifest uses { "Main": [ { "file": "main.js" } ] }
    const main = injects.Main || injects.main || []
    if (Array.isArray(main)) {
      for (const item of main) {
        if (typeof item === "string") files.push({ file: item })
        else if (item && item.file) files.push(item)
      }
    }
  }

  return files
}

function escape_script(code) {
  return String(code).replace(/<\/script/gi, "<\\/script")
}

function load_plugins(data_dir) {
  extract_packages(data_dir)

  const disabled = read_json(join(data_dir, "disabled.json")) || []
  const disabled_set = new Set(Array.isArray(disabled) ? disabled : [])
  const roots = [
    join(data_dir, "plugins"),
    join(data_dir, "plugins_dev"),
    join(data_dir, "plugins_runtime")
  ]

  const loaded = []
  const seen = new Set()

  for (const root of roots) {
    if (!fs.is_dir(root)) continue
    for (const entry of fs.list(root)) {
      const dir = join(root, entry)
      if (!fs.is_dir(dir)) continue
      const manifest = read_json(join(dir, "manifest.json"))
      if (!manifest || !manifest.name) continue
      if (manifest.hide === true || manifest["hide"] === true) continue

      const slug = manifest.slug || slugify(manifest.name)
      if (disabled_set.has(slug) || disabled_set.has(manifest.name)) continue
      if (seen.has(slug)) continue
      seen.add(slug)

      const resources = []
      for (const ref of collect_resources(root, manifest)) {
        let rel = String(ref.file || "").replace(/^[\\/]+/, "").replace(/^\.\//, "")
        if (!rel) continue
        const content = fs.read_text(join(dir, rel))
        if (content === undefined) {
          infra.log("[Chromatic Cloud] Missing plugin resource:", slug, rel)
          continue
        }
        const is_css = ref.css === true || rel.toLowerCase().endsWith(".css") ||
          (ref.type && String(ref.type).toLowerCase() === "css")
        resources.push({ content, is_css, file: rel })
      }
      if (!resources.length) continue

      manifest.slug = slug
      loaded.push({
        manifest: {
          slug: slug,
          name: manifest.name,
          version: manifest.version || "0.0.0",
          author: manifest.author || "",
          description: manifest.description || "",
          type: manifest.type || "extension",
          betterncm_version: manifest.betterncm_version || BETTERNCM_COMPAT_VERSION
        },
        resources
      })
    }
  }
  return loaded
}

let data_dir = ""
let plugins = []
try {
  data_dir = fs.data_dir()
  infra.log("[Chromatic Cloud] data_dir =", data_dir)
  plugins = load_plugins(data_dir)
  infra.log("[Chromatic Cloud] discovered", String(plugins.length), "plugins")
} catch (e) {
  infra.log("[Chromatic Cloud] HOST INIT ERROR:", String(e), e && e.stack ? String(e.stack) : "")
}

chrome.blink.add_blink_parse_html_manipulator(html => {
  if (!html.includes("<body") || !html.includes("</html>")) return html
  if (html.includes('data-chromatic-cloud-host="1"')) return html

  // Re-scan plugin directories on each document so manifest/script edits take
  // effect on page reload without restarting NetEase Cloud Music.
  const current = load_plugins(data_dir)
  const manifests = current.map(p => p.manifest)
  const runtime = RUNTIME_BOOTSTRAP
    .replace("__CC_MANIFESTS__", JSON.stringify(manifests))
    .replace("__CC_SOURCES__", JSON.stringify(MARKET_SOURCES))
    .replace("__CC_DATA_PATH__", JSON.stringify(data_dir))
    .replace(/__CC_BNM_VERSION__/g, BETTERNCM_COMPAT_VERSION)
    .replace(/__CC_VERSION__/g, CHROMATIC_CLOUD_VERSION)

  let payload = `<script data-chromatic-cloud-host="1">\n${escape_script(runtime)}\n</script>\n`

  for (const plugin of current) {
    const slug = plugin.manifest.slug
    for (const res of plugin.resources) {
      if (res.is_css) {
        payload += `<style data-chromatic-plugin="${slug}" data-file="${res.file}">\n${res.content}\n</style>\n`
      } else {
        const wrapped = `;(function(plugin, betterncm, loadedPlugins){\n${res.content}\n})(window.__ccCreatePlugin(${JSON.stringify(slug)}), window.betterncm, window.loadedPlugins);`
        payload += `<script data-chromatic-plugin="${slug}" data-file="${res.file}">\n${escape_script(wrapped)}\n</script>\n`
      }
    }
  }

  infra.log(`[Chromatic Cloud] Injected ${current.length} plugins into main document`)
  return html.replace("<body", `${payload}<body`)
})

infra.log(`[Chromatic Cloud] Plugin host ready, ${plugins.length} plugin(s) discovered at ${data_dir}`)
