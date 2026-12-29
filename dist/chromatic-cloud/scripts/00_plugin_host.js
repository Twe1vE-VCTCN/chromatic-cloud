// Chromatic Cloud plugin host (runs in the QuickJS main-process script engine).
// Loads BetterNCM-compatible plugins from plugins/, plugins_dev/ and .plugin
// packages in packages/, then injects their startup scripts / injects.Main
// resources into the NetEase Cloud Music main document.
import { chrome, fs, infra } from "chromatic"

const CHROMATIC_CLOUD_VERSION = "0.3.0"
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
// Implements BetterNCM 1.3.4 `betterncm` (async HTTP fs) and BetterNCM v2
// `betterncm_native` (sync XHR fs) against the main-process local HTTP bridge.
const RUNTIME_BOOTSTRAP = String.raw`
;(function () {
  if (window.__ccRuntime) return;
  window.__ccRuntime = true;

  var manifests = __CC_MANIFESTS__;
  var sources = __CC_SOURCES__;
  var dataPath = __CC_DATA_PATH__;
  var apiBase = __CC_API_BASE__;
  var apiKey = __CC_API_KEY__;

  var onLoadFns = [];
  var onAllFns = [];
  var configFns = {};
  var unloadFns = {};

  var e = encodeURIComponent;
  var apiPath = apiBase + "/api";
  window.BETTERNCM_API_PATH = apiPath;
  window.BETTERNCM_API_KEY = apiKey;

  function betterncmFetch(relPath, option) {
    option = option || {};
    option.headers = option.headers || {};
    if (!option.ignoreApiKey) option.headers["BETTERNCM_API_KEY"] = apiKey;
    return fetch(apiPath + relPath, option);
  }
  window.betterncmFetch = betterncmFetch;

  function syncRequest(relPath, method, body) {
    var xhr = new XMLHttpRequest();
    xhr.open(method || "GET", apiPath + relPath, false);
    xhr.setRequestHeader("BETTERNCM_API_KEY", apiKey);
    try { xhr.send(body === undefined ? null : body); } catch (err) { return { status: 0, text: "" }; }
    return { status: xhr.status, text: xhr.responseText };
  }

  function propUrl(path) {
    return "/fs/get_properties?path=" + e(path);
  }

  var fsApi = {
    readDir: function (folderPath) {
      return betterncmFetch("/fs/read_dir?path=" + e(folderPath)).then(function (r) { return r.json(); });
    },
    readDirWithDetails: function (folderPath) {
      return betterncmFetch("/fs/read_dir_with_details?path=" + e(folderPath)).then(function (r) { return r.json(); });
    },
    readFileText: function (filePath) {
      return betterncmFetch("/fs/read_file_text?path=" + e(filePath)).then(function (r) { return r.text(); });
    },
    readFile: function (filePath) {
      return betterncmFetch("/fs/read_file?path=" + e(filePath)).then(function (r) { return r.blob(); });
    },
    mountDir: function (filePath) {
      return betterncmFetch("/fs/mount_dir?path=" + e(filePath)).then(function (r) { return r.text(); });
    },
    mountFile: function (filePath) {
      return betterncmFetch("/fs/mount_file?path=" + e(filePath)).then(function (r) { return r.text(); });
    },
    unzip: function (zipPath, unzipDest) {
      if (unzipDest === undefined) unzipDest = zipPath + "_extracted/";
      return betterncmFetch("/fs/unzip_file?path=" + e(zipPath) + "&dest=" + e(unzipDest))
        .then(function (r) { return r.text(); })
        .then(function (t) { return parseInt(t, 10) === 0; });
    },
    writeFileText: function (filePath, content) {
      return betterncmFetch("/fs/write_file_text?path=" + e(filePath), { method: "POST", body: content })
        .then(function (r) { return r.status === 200; });
    },
    writeFile: function (filePath, content) {
      var fd = new FormData();
      fd.append("file", content);
      return betterncmFetch("/fs/write_file?path=" + e(filePath), { method: "POST", body: fd })
        .then(function (r) { return r.status === 200; });
    },
    mkdir: function (dirPath) {
      return betterncmFetch("/fs/mkdir?path=" + e(dirPath)).then(function (r) { return r.status === 200; });
    },
    exists: function (path) {
      return betterncmFetch("/fs/exists?path=" + e(path)).then(function (r) { return r.json(); });
    },
    remove: function (path) {
      return betterncmFetch("/fs/remove?path=" + e(path)).then(function (r) { return r.status === 200; });
    },
    rename: function (path, dest) {
      return betterncmFetch("/fs/rename?path=" + e(path) + "&dest=" + e(dest))
        .then(function (r) { return r.status === 200; });
    }
  };

  var appApi = {
    getDataPath: function () {
      return betterncmFetch("/app/datapath").then(function (r) { return r.text(); })
        .then(function (p) { return p.replace(/\//g, "\\"); });
    },
    getNCMPath: function () {
      return betterncmFetch("/app/ncmpath").then(function (r) { return r.text(); });
    },
    getVersion: function () { return Promise.resolve("__CC_BNM_VERSION__"); },
    getBetterNCMVersion: function () {
      return betterncmFetch("/app/version").then(function (r) { return r.text(); });
    },
    readConfig: function (key, defaultValue) {
      return betterncmFetch("/app/read_config?key=" + e(key) + "&default=" + e(defaultValue))
        .then(function (r) { return r.text(); });
    },
    writeConfig: function (key, value) {
      return betterncmFetch("/app/write_config?key=" + e(key) + "&value=" + e(value))
        .then(function (r) { return r.status === 200; });
    },
    openFileDialog: function (filter, initialDir) {
      return betterncmFetch("/app/open_file_dialog?filter=" + e(filter || "") +
        "&initialDir=" + e(initialDir || "")).then(function (r) { return r.text(); });
    },
    isLightTheme: function () {
      return betterncmFetch("/app/is_light_theme").then(function (r) { return r.json(); });
    },
    getNCMWinPos: function () {
      return betterncmFetch("/app/get_win_position", { ignoreApiKey: true })
        .then(function (r) { return r.json(); });
    },
    reloadPlugins: function () {
      return betterncmFetch("/app/reload_plugin").then(function (r) { return r.status === 200; });
    },
    showConsole: function (show) {
      return betterncmFetch("/app/show_console?" + (!show ? "hide" : ""))
        .then(function (r) { return r.status === 200; });
    },
    setRoundedCorner: function () { return Promise.resolve(true); },
    takeBackgroundScreenshot: function () {
      return Promise.reject(new Error("takeBackgroundScreenshot is not supported"));
    },
    exec: function () {
      return Promise.reject(new Error("betterncm.app.exec is disabled in Chromatic Cloud"));
    }
  };

  var utilsApi = {
    delay: function (ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    },
    debounce: function (fn, interval) {
      var timer = 0;
      return function () {
        var ctx = this, args = arguments;
        clearTimeout(timer);
        timer = setTimeout(function () { fn.apply(ctx, args); }, interval || 0);
      };
    },
    waitForElement: function (selector, interval) {
      interval = interval || 50;
      return new Promise(function (resolve) {
        var tick = function () {
          var el = document.querySelector(selector);
          if (el) { resolve(el); return; }
          setTimeout(tick, interval);
        };
        tick();
      });
    },
    waitForFunction: function (fn, interval) {
      interval = interval || 50;
      return new Promise(function (resolve) {
        var tick = function () {
          var val;
          try { val = fn(); } catch (err) {}
          if (val) { resolve(val); return; }
          setTimeout(tick, interval);
        };
        tick();
      });
    },
    dom: function (tag, settings) {
      var el = document.createElement(tag);
      settings = settings || {};
      for (var k in settings) {
        if (k === "class" || k === "className") el.className = settings[k];
        else if (k === "style" && typeof settings[k] === "object") {
          for (var s in settings[k]) el.style[s] = settings[k][s];
        } else if (k.slice(0, 2) === "on" && typeof settings[k] === "function") {
          el.addEventListener(k.slice(2), settings[k]);
        } else if (settings[k] !== undefined && settings[k] !== null) {
          el.setAttribute(k, String(settings[k]));
        }
      }
      for (var i = 3; i < arguments.length; i++) {
        var child = arguments[i];
        if (child === null || child === undefined) continue;
        el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
      }
      return el;
    }
  };

  // BetterNCM v2 native (synchronous) API object, backed by sync XHR.
  var nativeFs = {
    readDir: function (path) { return JSON.parse(syncRequest("/fs/read_dir?path=" + e(path)).text); },
    readDirWithDetails: function (path) { return JSON.parse(syncRequest("/fs/read_dir_with_details?path=" + e(path)).text); },
    readFileText: function (path) { return syncRequest("/fs/read_file_text?path=" + e(path)).text; },
    readFileTextAsync: function (path, callback) {
      fsApi.readFileText(path).then(function (t) { if (typeof callback === "function") callback(t); });
      return undefined;
    },
    watchDirectory: function (path, callback) {
      var timer = setInterval(function () {
        if (typeof callback === "function") callback(path, "");
      }, 1000);
      return timer;
    },
    unzip: function (path, dest) {
      var r = syncRequest("/fs/unzip_file?path=" + e(path) + "&dest=" + e(dest));
      return parseInt(r.text, 10) === 0;
    },
    rename: function (path, dest) { return syncRequest("/fs/rename?path=" + e(path) + "&dest=" + e(dest)).status === 200; },
    mkdir: function (path) { return syncRequest("/fs/mkdir?path=" + e(path)).status === 200; },
    exists: function (path) { return JSON.parse(syncRequest("/fs/exists?path=" + e(path)).text); },
    getProperties: function (path) {
      try { return JSON.parse(syncRequest(propUrl(path)).text); } catch (err) {
        return { name: "", path: path, size: 0, type: "unknown", extension: "", lastModified: 0, hidden: false, system: false };
      }
    },
    writeFileText: function (path, body) {
      return syncRequest("/fs/write_file_text?path=" + e(path), "POST", body).status === 200;
    },
    remove: function (path) { return syncRequest("/fs/remove?path=" + e(path)).status === 200; },
    getDisks: function () {
      var out = [];
      var mask = syncRequest("/fs/get_disks").text;
      try { out = JSON.parse(mask); } catch (err) {}
      return out;
    },
    getLibraries: function () {
      var out = [];
      try { out = JSON.parse(syncRequest("/fs/get_libraries").text); } catch (err) {}
      return out;
    }
  };

  var nativeApp = {
    datapath: function () { return dataPath; },
    ncmpath: function () { return syncRequest("/app/ncmpath").text; },
    version: function () { return "__CC_BNM_VERSION__"; },
    readConfig: function (key, def) {
      return syncRequest("/app/read_config?key=" + e(key) + "&default=" + e(def || "")).text;
    },
    writeConfig: function (key, value) {
      return syncRequest("/app/write_config?key=" + e(key) + "&value=" + e(value)).status === 200;
    },
    openFileDialog: function (filter, initialDir) {
      return syncRequest("/app/open_file_dialog?filter=" + e(filter || "") +
        "&initialDir=" + e(initialDir || "")).text;
    },
    reloadIgnoreCache: function () { return true; },
    restart: function () { location.reload(); return true; },
    crash: function () { return undefined; }
  };

  window.betterncm_native = {
    fs: nativeFs,
    app: nativeApp,
    native_plugin: { getRegisteredAPIs: function () { return []; }, call: function () { return undefined; } }
  };

  window.loadedPlugins = {};
  window.betterncm = {
    version: "__CC_BNM_VERSION__",
    chromaticCloudVersion: "__CC_VERSION__",
    processType: "Renderer",
    plugins: manifests,
    sources: sources,
    apiBase: apiBase,
    app: appApi,
    fs: fsApi,
    utils: utilsApi,
    pluginManager: {
      getPlugins: function () { return manifests.slice(); },
      getPluginBySlug: function (slug) {
        for (var i = 0; i < manifests.length; i++) {
          if (manifests[i].slug === slug) return manifests[i];
        }
        return null;
      }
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
let api_info = { base: "", key: "" }
let plugins = []
try {
  data_dir = fs.data_dir()
  api_info = read_json(join(data_dir, "api.json")) || api_info
  infra.log("[Chromatic Cloud] data_dir =", data_dir, "api =", api_info.base)
  plugins = load_plugins(data_dir)
  infra.log("[Chromatic Cloud] discovered", String(plugins.length), "plugins")
} catch (e) {
  infra.log("[Chromatic Cloud] HOST INIT ERROR:", String(e), e && e.stack ? String(e.stack) : "")
}

chrome.blink.add_blink_parse_html_manipulator(html => {
  if (!html.includes("<body") || !html.includes("</html>")) return html
  if (html.includes('data-chromatic-cloud-host="1"')) return html

  // API bridge may start slightly after the QuickJS engine; re-read on demand.
  const api = read_json(join(data_dir, "api.json")) || api_info
  if (api.base) api_info = api

  // Re-scan plugin directories on each document so manifest/script edits take
  // effect on page reload without restarting NetEase Cloud Music.
  const current = load_plugins(data_dir)
  const manifests = current.map(p => p.manifest)
  const runtime = RUNTIME_BOOTSTRAP
    .replace("__CC_MANIFESTS__", JSON.stringify(manifests))
    .replace("__CC_SOURCES__", JSON.stringify(MARKET_SOURCES))
    .replace("__CC_DATA_PATH__", JSON.stringify(data_dir))
    .replace("__CC_API_BASE__", JSON.stringify(api_info.base))
    .replace("__CC_API_KEY__", JSON.stringify(api_info.key))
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
