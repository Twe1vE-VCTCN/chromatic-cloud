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

  var meta = window.__CC_HOST_META__ || {};
  var manifests = meta.manifests || [];
  var sources = meta.sources || [];
  var dataPath = meta.dataPath || "";
  var apiBase = meta.apiBase || "";
  var apiKey = meta.apiKey || "";
  var bnmVersion = meta.bnmVersion || "1.3.4";
  var ccVersion = meta.version || "0.3.0";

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
    getVersion: function () { return Promise.resolve(bnmVersion); },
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
    // BetterNCM records native template hijacks here. Chromatic Cloud does not
    // patch NetEase's native template engine, so the honest answer is an empty
    // list; plugins that check it degrade gracefully instead of throwing.
    getSucceededHijacks: function () {
      return Promise.resolve([]);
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
      for (var i = 2; i < arguments.length; i++) {
        var child = arguments[i];
        if (child === null || child === undefined) continue;
        el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
      }
      return el;
    }
  };

  // BetterNCM exposes dom() as a page global (StylesheetLoader, MoTheme and
  // many settings pages call it without importing anything).
  window.dom = utilsApi.dom;

  // BetterNCM also bridges React's JSX helpers onto window once NetEase has
  // exposed React: compiled plugins such as BGEnhanced call h(...) directly.
  function installReactBridge() {
    try {
      if (!window.h && window.React && typeof window.React.createElement === "function") {
        window.h = window.React.createElement;
      }
      if (!window.f && window.React) window.f = window.React.Fragment;
    } catch (err) {}
    return !!(window.h && window.f);
  }
  installReactBridge();
  (function waitReactBridge() {
    if (installReactBridge()) return;
    setTimeout(waitReactBridge, 120);
  })();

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
    version: function () { return bnmVersion; },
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
  // NetEase client version, parsed from the Chromium UA
  // (NeteaseMusicDesktop/3.1.46.205697). Several plugins read it through
  // betterncm.ncm to pick version specific selectors.
  var ncmVersion = "3.1.46";
  try {
    var uaVer = /NeteaseMusicDesktop\/([0-9]+(?:\.[0-9]+)*)/i.exec(navigator.userAgent || "");
    if (uaVer) ncmVersion = uaVer[1];
  } catch (err) {}
  var ncmApi = {
    getNCMVersion: function () { return String(ncmVersion).split(".").slice(0, 3).join("."); },
    getNCMFullVersion: function () { return ncmVersion; },
    getNCMPackageVersion: function () { return ncmVersion; },
    getNCMBuild: function () {
      var parts = String(ncmVersion).split(".");
      return parts.length > 3 ? parts.slice(3).join(".") : "";
    },
    openUrl: function (url) {
      try { window.open(String(url || ""), "_blank"); } catch (err) {}
    },
    // BetterNCM locates NetEase's internal closures through native memory
    // scanning, which Chromatic Cloud does not provide. Returning null lets
    // callers such as gk4-screen-music-bridge fall back to DOM based logic.
    findApiFunction: function () { return null; }
  };

  window.betterncm = {
    version: bnmVersion,
    chromaticCloudVersion: ccVersion,
    processType: "Renderer",
    plugins: manifests,
    sources: sources,
    apiBase: apiBase,
    app: appApi,
    fs: fsApi,
    utils: utilsApi,
    ncm: ncmApi,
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

  // Per-plugin settings for BetterNCM's synchronous plugin.getConfig/setConfig.
  // Stored as <dataPath>/plugin_config/<slug>.json (written through the sync
  // fs bridge, so values are not limited by URL length).
  var configSep = dataPath.indexOf("\\") >= 0 ? "\\" : "/";
  var pluginConfigDir = dataPath + configSep + "plugin_config";
  var pluginConfigStore = {};
  var pluginConfigDirReady = false;

  function pluginConfigPath(slug) {
    return pluginConfigDir + configSep + String(slug).replace(/[^a-zA-Z0-9_.-]/g, "_") + ".json";
  }

  function loadPluginConfig(slug) {
    if (pluginConfigStore[slug]) return pluginConfigStore[slug];
    var obj = {};
    try {
      var raw = nativeFs.readFileText(pluginConfigPath(slug));
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !(parsed instanceof Array)) obj = parsed;
      }
    } catch (err) {}
    pluginConfigStore[slug] = obj;
    return obj;
  }

  function savePluginConfig(slug) {
    try {
      if (!pluginConfigDirReady) {
        nativeFs.mkdir(pluginConfigDir);
        pluginConfigDirReady = true;
      }
      nativeFs.writeFileText(pluginConfigPath(slug), JSON.stringify(pluginConfigStore[slug]));
    } catch (err) {}
  }

  window.__ccCreatePlugin = function (slug) {
    var m = null;
    for (var i = 0; i < manifests.length; i++) {
      if (manifests[i].slug === slug || manifests[i].name === slug) { m = manifests[i]; break; }
    }
    if (!m) m = { name: slug, slug: slug, version: "0.0.0", author: "" };
    slug = m.slug;

    var p = window.loadedPlugins[slug];
    if (!p) {
      // BetterNCM's plugin object (exposed as plugin / this.mainPlugin) is an
      // EventTarget: LibFrontendPlay does this.mainPlugin.dispatchEvent(...)
      // and other plugins listen on loadedPlugins.<Lib>.addEventListener.
      p = Object.assign(typeof EventTarget === "function" ? new EventTarget() : {}, {
        manifest: m,
        name: m.name,
        slug: slug,
        version: m.version,
        author: m.author,
        description: m.description || "",
        pluginPath: m.pluginPath || "",
        mainPlugin: null,
        getConfig: function (key, defaultValue) {
          var store = loadPluginConfig(slug);
          if (arguments.length === 0) return store;
          return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : defaultValue;
        },
        setConfig: function (key, value) {
          var store = loadPluginConfig(slug);
          store[key] = value;
          savePluginConfig(slug);
          return value;
        },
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
      });
      p.mainPlugin = p;
      window.loadedPlugins[slug] = p;
      window.loadedPlugins[m.name] = p;
    }
    return p;
  };

  window.plugin = window.__ccCreatePlugin("__global__");
  window.__ccConfigFns = configFns;

  var started = false;
  // NetEase renders its React shell shortly after the plugin scripts run
  // (measured: React/ReactDOM at ~1.9s, playback footer ~7ms later, while the
  // bar wrapper only appears around 3.5s). Plugins that touch the main layout
  // from onLoad crash when called before that shell exists, so wait for the
  // root content plus the playback footer (4s timeout as a fallback).
  function appShellReady() {
    if (!document.body) return false;
    var root = document.getElementById("root");
    if (!root || root.childElementCount === 0) return false;
    return !!(document.querySelector("footer") ||
      document.querySelector(".brt") ||
      document.querySelector('[class*="DefaultBarWrapper_"]'));
  }

  function start() {
    if (started) return;
    started = true;
    var loadFired = false;
    var allFired = false;
    var fireLoad = function () {
      if (loadFired) return;
      loadFired = true;
      for (var i = 0; i < onLoadFns.length; i++) {
        var item = onLoadFns[i];
        var p = window.loadedPlugins[item.slug];
        // BetterNCM calls onLoad(fn) with the plugin object as both "this" and
        // the first argument (BGEnhanced reads p.mainPlugin, StylesheetLoader
        // writes this.loadStylesheet).
        try {
          item.fn.call(p, p);
        } catch (e) {
          console.error("[Chromatic Cloud] plugin.onLoad failed:", item.slug, e);
        }
      }
    };
    var fireAll = function () {
      if (allFired) return;
      allFired = true;
      for (var j = 0; j < onAllFns.length; j++) {
        var a = onAllFns[j];
        var p2 = window.loadedPlugins[a.slug];
        // BetterNCM passes the loaded plugin table so themes can reach
        // dependencies such as plugins.StylesheetLoader.
        try {
          a.fn.call(p2, window.loadedPlugins);
        } catch (e) {
          console.error("[Chromatic Cloud] plugin.onAllPluginsLoaded failed:", a.slug, e);
        }
      }
      window.dispatchEvent(new CustomEvent("chromatic-cloud:plugins-ready", { detail: manifests }));
    };
    var waitStart = Date.now();
    var waitForShell = function () {
      if (appShellReady() || Date.now() - waitStart > 4000) {
        fireLoad();
        // Let onLoad side effects (StylesheetLoader registering loadStylesheet)
        // settle before dependent plugins run their onAllPluginsLoaded.
        setTimeout(fireAll, 50);
        return;
      }
      setTimeout(waitForShell, 80);
    };
    waitForShell();
  }

  // Called by __cc_loader.js after every external plugin script has executed.
  window.__ccRuntimeStart = start;
  // Safety net if the external loader fails to complete.
  setTimeout(start, 8000);
})();
`

// External loader served from the local HTTP bridge. Its own URL determines
// the static asset base, so the HTML manipulator only emits one <script src>.
const LOADER_SCRIPT = String.raw`
;(function () {
  if (window.__ccLoaderRan) return;
  window.__ccLoaderRan = true;

  var currentScript = document.currentScript;
  var selfSrc = currentScript && currentScript.src ? currentScript.src : "";
  var base = selfSrc.slice(0, selfSrc.lastIndexOf("/") + 1);
  var head = document.head || document.documentElement;

  function appendAsset(url, slug, file, isCss) {
    return new Promise(function (resolve) {
      var el = document.createElement(isCss ? "link" : "script");
      if (isCss) el.rel = "stylesheet";
      el.setAttribute("data-chromatic-plugin", slug);
      el.setAttribute("data-file", file);
      if (isCss) el.href = url;
      else el.src = url;
      el.onload = resolve;
      el.onerror = resolve;
      head.appendChild(el);
    });
  }

  function finish() {
    if (typeof window.__ccRuntimeStart === "function") window.__ccRuntimeStart();
  }

  fetch(base + "__cc_host.json", { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (meta) {
      window.__CC_HOST_META__ = meta;
      return appendAsset(base + "__cc_runtime.js", "__cc_runtime", "__cc_runtime.js", false);
    })
    .then(function () {
      var items = (window.__CC_HOST_META__ && window.__CC_HOST_META__.resources) || [];
      var chain = Promise.resolve();
      for (var i = 0; i < items.length; i++) {
        (function (item) {
          chain = chain.then(function () {
            return appendAsset(base + item.asset, item.slug, item.file, item.is_css);
          });
        })(items[i]);
      }
      return chain;
    })
    .then(finish)
    .catch(function (err) {
      console.error("[Chromatic Cloud] external plugin loader failed:", err);
      finish();
    });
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

// Materialise the runtime, external loader and wrapped plugin resources as
// static files under plugins_runtime/, served by the local HTTP bridge.
function write_runtime_assets(data_dir, current, api) {
  const out = join(data_dir, "plugins_runtime")
  if (!fs.is_dir(out)) fs.create_dir(out)
  fs.write_text(join(out, "__cc_loader.js"), LOADER_SCRIPT)
  fs.write_text(join(out, "__cc_runtime.js"), RUNTIME_BOOTSTRAP)

  const resources = []
  for (const plugin of current) {
    const slug = plugin.manifest.slug
    const safe_slug = String(slug).replace(/[^a-zA-Z0-9_-]/g, "_")
    for (let i = 0; i < plugin.resources.length; i++) {
      const res = plugin.resources[i]
      const asset = "__cc_asset_" + safe_slug + "_" + i + (res.is_css ? ".css" : ".js")
      let content = res.content
      if (!res.is_css) {
        // `.call(plugin, ...)` so module-level `this` is the plugin object
        // (StylesheetLoader does `this.loadStylesheet = ...` from onLoad).
        const call = `window.__ccCreatePlugin(${JSON.stringify(slug)})`
        content = `;(function(plugin, betterncm, loadedPlugins){\n${res.content}\n}).call(${call}, ${call}, window.betterncm, window.loadedPlugins);`
      }
      fs.write_text(join(out, asset), content)
      resources.push({ slug: slug, file: res.file, is_css: res.is_css, asset: asset })
    }
  }

  const meta = {
    manifests: current.map(p => p.manifest),
    sources: MARKET_SOURCES,
    dataPath: data_dir,
    apiBase: api.base,
    apiKey: api.key,
    bnmVersion: BETTERNCM_COMPAT_VERSION,
    version: CHROMATIC_CLOUD_VERSION,
    resources: resources
  }
  fs.write_text(join(out, "__cc_host.json"), JSON.stringify(meta))
  return resources.length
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
      // NOTE: manifest.hide only hides a plugin from BetterNCM's plugin list
      // (PluginMarket and MoreHooks ship with it). It must still be loaded.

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
          betterncm_version: manifest.betterncm_version || BETTERNCM_COMPAT_VERSION,
          pluginPath: dir
        },
        resources
      })
    }
  }
  return loaded
}

let data_dir = ""
let api_info = { base: "", key: "", static: "" }
let plugins = []
try {
  data_dir = fs.data_dir()
  api_info = read_json(join(data_dir, "api.json")) || api_info
  infra.log("[Chromatic Cloud] data_dir =", data_dir, "api =", api_info.base, "static =", api_info.static)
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
  if (!api_info.static) {
    infra.log("[Chromatic Cloud] HTTP static bridge unavailable; skipping injection")
    return html
  }

  // Re-scan plugin directories on each document so manifest/script edits take
  // effect on page reload without restarting NetEase Cloud Music.
  const current = load_plugins(data_dir)
  const asset_count = write_runtime_assets(data_dir, current, api_info)
  const loader_tag = `<script data-chromatic-cloud-host="1" src="${api_info.static}__cc_loader.js"></script>\n`
  // NetEase's CSP script-src whitelist does not include 127.0.0.1:<random port>.
  // Allow only the current local bridge origin so external plugin scripts load.
  let out_html = html
  if (/<meta[^>]+Content-Security-Policy/i.test(html)) {
    out_html = out_html.replace(
      /(<meta[^>]+Content-Security-Policy[^>]*content="script-src\s+)/i,
      (m) => m + api_info.base + " "
    )
  }
  infra.log(`[Chromatic Cloud] Injected ${current.length} plugins (${asset_count} assets) via HTTP loader`)
  return out_html.replace("<body", `${loader_tag}<body`)
})

infra.log(`[Chromatic Cloud] Plugin host ready, ${plugins.length} plugin(s) discovered at ${data_dir}`)
