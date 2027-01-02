// Chromatic Cloud plugin host (runs in the QuickJS main-process script engine).
// Loads BetterNCM-compatible plugins from plugins/, plugins_dev/ and .plugin
// packages in packages/, then injects their startup scripts / injects.Main
// resources into the NetEase Cloud Music main document.
import { chrome, fs, infra } from "chromatic"

const CHROMATIC_CLOUD_VERSION = "0.5.2"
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
  var ccVersion = meta.version || "0.5.2";

  // CEF 72 (Chromium 72) lacks these ES2022 helpers used by some plugins.
  if (typeof window.structuredClone !== "function") {
    window.structuredClone = function (value) {
      function clone(v, memo) {
        if (v === null || typeof v !== "object") return v;
        if (memo.has(v)) return memo.get(v);
        if (v instanceof Date) return new Date(v.getTime());
        if (v instanceof RegExp) return new RegExp(v.source, v.flags);
        if (v instanceof ArrayBuffer) return v.slice(0);
        if (typeof DataView !== "undefined" && v instanceof DataView) {
          return new DataView(v.buffer.slice(0), v.byteOffset, v.byteLength);
        }
        if (ArrayBuffer.isView(v)) {
          return new v.constructor(v.buffer.slice(0), v.byteOffset, v.length);
        }
        if (v instanceof Map) {
          var m = new Map();
          memo.set(v, m);
          v.forEach(function (val, key) { m.set(clone(key, memo), clone(val, memo)); });
          return m;
        }
        if (v instanceof Set) {
          var s = new Set();
          memo.set(v, s);
          v.forEach(function (val) { s.add(clone(val, memo)); });
          return s;
        }
        var out = Array.isArray(v) ? [] : Object.create(Object.getPrototypeOf(v) || null);
        memo.set(v, out);
        var keys = Object.keys(v);
        for (var i = 0; i < keys.length; i++) out[keys[i]] = clone(v[keys[i]], memo);
        return out;
      }
      return clone(value, new Map());
    };
  }
  if (!Object.hasOwn) {
    Object.hasOwn = function (obj, prop) {
      return Object.prototype.hasOwnProperty.call(obj, prop);
    };
  }
  if (!Array.prototype.at) {
    Array.prototype.at = function (index) {
      var i = Math.trunc(Number(index) || 0);
      if (i < 0) i += this.length;
      return i < 0 || i >= this.length ? undefined : this[i];
    };
  }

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

  // BetterNCM compat globals. BETTERNCM_API_PORT is the local bridge port;
  // BETTERNCM_FILES_PATH is a URL prefix that serves files inside the data
  // directory (StyleSnippet, DowngradeOK, LiveSongPlayer and InfLink build
  // URLs as FILES_PATH + pluginPath-minus-dataPath + "/index.html").
  var apiPortMatch = /:([0-9]+)/.exec(apiBase || "");
  window.BETTERNCM_API_PORT = apiPortMatch ? parseInt(apiPortMatch[1], 10) : 0;
  var betterncmFilesPath = "";
  try {
    var mountedDataDir = syncRequest("/fs/mount_dir?path=" + e(dataPath)).text;
    if (mountedDataDir && mountedDataDir.indexOf("http") === 0) {
      betterncmFilesPath = mountedDataDir + "/";
    }
  } catch (err) {}
  window.BETTERNCM_FILES_PATH = betterncmFilesPath;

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
    },
    getDisks: function () {
      return betterncmFetch("/fs/get_disks").then(function (r) { return r.json(); });
    },
    getLibraries: function () {
      return betterncmFetch("/fs/get_libraries").then(function (r) { return r.json(); });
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
    exec: function (cmd) {
      // BetterNCM spawns the command detached and exposes the PID. Callers
      // (HideLyric daemon, InfLink RPC, LogCleaner, taskbar_lyrics_extension)
      // only check that the promise resolves truthy.
      return betterncmFetch("/app/exec?cmd=" + e(String(cmd === undefined ? "" : cmd)))
        .then(function (r) {
          if (r.status !== 200) throw new Error("betterncm.app.exec failed");
          return r.text();
        });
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
  // ---- Playback state (betterncm.ncm.getPlayingSong / getPlaying / findApiFunction("getPlaying")) ----
  // The NetEase page ships "channel" (native bridge; LibFrontendPlay hooks the
  // same surface) and "APP_CONF". We cache the audio id / duration / progress
  // / play state from audioplayer.* channel events and resolve song metadata
  // through the client's own /api/v3/song/detail endpoint (same trick as
  // AMLL), with the player bar text as the immediate fallback.
  var playback = {
    audioId: "", durationMs: 0, progress: 0, loadProgress: 0, playState: 0,
    apiSongId: 0, lyricSongId: 0,
    songData: null, songDataId: 0, detailFetched: {},
    barKey: "", barResolveId: 0
  };

  // Song id sources, strongest first: audioplayer channel events, song ids
  // seen on the page's own song/lyric/detail API calls (hooked below), then
  // the player bar text resolved through the client search endpoint.
  function playbackSongId() {
    if (playback.audioId) {
      var n = parseInt(String(playback.audioId).split(",")[0], 10);
      if (n > 0) return n;
    }
    if (playback.lyricSongId > 0) return playback.lyricSongId;
    if (playback.apiSongId > 0) return playback.apiSongId;
    return 0;
  }

  // Bar text and search results can differ in punctuation ("爱 请问怎么走" vs
  // "爱，请问怎么走"), so compare with punctuation stripped.
  function songNamesMatch(a, b) {
    var na = normName(a), nb = normName(b);
    if (!na || !nb) return false;
    return na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0;
  }
  function normName(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/g, "");
  }

  // The player bar shows the current song as plain text (no song id in the
  // 3.1.46 DOM): song name under [data-testid="tid_minibar_title"] /
  // .vinly-title, artist inside .author.
  function barText(el) {
    if (!el) return "";
    var clone = el.cloneNode(true);
    var junk = clone.querySelectorAll('[class*="vip"], [class*="tag"]');
    for (var i = 0; i < junk.length; i++) junk[i].remove();
    return (clone.textContent || "").trim();
  }

  function parseSongFromBar() {
    try {
      var nameEl = document.querySelector('[data-testid="tid_minibar_title"] .vinly-title') ||
        document.querySelector('.vinly-title') ||
        document.querySelector('[data-testid="tid_minibar_title"]');
      var name = barText(nameEl);
      if (!name) return null;
      var artists = [];
      var container = document.querySelector('[data-testid="tid_minibar_title"]');
      if (container) {
        var wrap = container.closest('[class*="info-wrapper"]') || container.parentElement;
        var authorEl = wrap ? wrap.querySelector('.author span') : null;
        var authorName = barText(authorEl);
        if (authorName) artists.push({ id: 0, name: authorName });
      }
      return {
        id: 0,
        name: name,
        artists: artists,
        album: {},
        duration: playback.durationMs || 0
      };
    } catch (err) { return null; }
  }

  // Resolve the bar text to a song id (and full metadata) through the
  // client's own search endpoint; cached per song+artist key.
  function resolveBarSong() {
    var bar = parseSongFromBar();
    if (!bar || !bar.name) return;
    var key = bar.name + "|" + (bar.artists.length ? bar.artists[0].name : "");
    if (key === playback.barKey) return;
    playback.barKey = key;
    var url = null;
    try {
      var domain = (window.APP_CONF && window.APP_CONF.domain) || "https://music.163.com";
      url = domain + "/api/search/get?s=" + encodeURIComponent(bar.name + " " + (bar.artists.length ? bar.artists[0].name : "")) + "&type=1&limit=3";
    } catch (err) { return; }
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      var s = d && d.result && d.result.songs && d.result.songs[0];
      if (!s || !s.id) return;
      playback.songData = {
        id: s.id,
        name: s.name || bar.name,
        artists: s.artists || bar.artists,
        album: s.album || {},
        duration: s.duration || 0
      };
      playback.songDataId = s.id;
    }).catch(function () { playback.barKey = ""; });
  }

  // Watch the page's own API traffic: song/lyric requests target the playing
  // song exactly, song/detail carries the id in either ?id= or ?c=[{"id":..}].
  function noteApiUrl(url) {
    try {
      if (url.indexOf("song") < 0) return;
      var idFromQuery = function (u) {
        var m = /[?&]id=(\d+)/.exec(u);
        return m ? parseInt(m[1], 10) : 0;
      };
      var idFromC = function (u) {
        var m = /c=([^&]+)/.exec(u);
        if (!m) return 0;
        try {
          var arr = JSON.parse(decodeURIComponent(m[1]));
          if (arr && arr[0] && arr[0].id) return parseInt(arr[0].id, 10) || 0;
        } catch (err) {}
        return 0;
      };
      if (/\/api\/song\/lyric|song\/lyric\/|\/api\/v1\/song\/lyric/.test(url)) {
        var lid = idFromQuery(url);
        if (lid > 0) playback.lyricSongId = lid;
        return;
      }
      if (/song\/detail|\/api\/v3\/song\//.test(url)) {
        var did = idFromQuery(url) || idFromC(url);
        if (did > 0) playback.apiSongId = did;
      }
    } catch (err) {}
  }

  (function installNetHooks() {
    if (window.__ccNetHooked) return;
    window.__ccNetHooked = true;
    try {
      var origFetch = window.fetch;
      if (typeof origFetch === "function") {
        window.fetch = function (input) {
          try {
            noteApiUrl(typeof input === "string" ? input : (input && input.url) || "");
          } catch (err) {}
          return origFetch.apply(this, arguments);
        };
      }
    } catch (err) {}
    try {
      var origOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url) {
        try { noteApiUrl(String(url || "")); } catch (err) {}
        return origOpen.apply(this, arguments);
      };
    } catch (err) {}
  })();

  function fetchSongDetail(id) {
    if (!id || playback.detailFetched[id]) return;
    playback.detailFetched[id] = true;
    var url = null;
    try {
      var domain = (window.APP_CONF && window.APP_CONF.domain) || "https://music.163.com";
      url = domain + "/api/v3/song/detail?c=" + encodeURIComponent('[{"id":' + id + '}]');
    } catch (err) { return; }
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      var s = d && d.songs && d.songs[0];
      if (!s || !s.id) return;
      playback.songData = {
        id: s.id,
        name: s.name || "",
        artists: s.artists || [],
        album: s.album || {},
        duration: s.duration || 0
      };
      playback.songDataId = s.id;
    }).catch(function () { delete playback.detailFetched[id]; });
  }

  function playingSongObject() {
    var id = playbackSongId();
    if (!id) {
      // No exact id yet: resolve the player bar text in the background and
      // return the immediate bar data so callers can at least read the name.
      var bar = parseSongFromBar();
      if (!bar || !bar.name) return null;
      resolveBarSong();
      if (playback.songData && playback.songData.id && songNamesMatch(bar.name, playback.songData.name)) {
        var cached = playback.songData;
        return songObject(cached, cached.id);
      }
      return songObject(bar, 0);
    }
    var data = (playback.songData && playback.songDataId === id) ? playback.songData : null;
    if (!data) {
      fetchSongDetail(id);
      data = parseSongFromBar() || { id: id, name: "", artists: [], album: {}, duration: playback.durationMs || 0 };
      if (data.id !== id) data.id = id;
    }
    return songObject(data, id);
  }

  function songObject(data, id) {
    if (!data.duration && playback.durationMs) data.duration = playback.durationMs;
    var duration = data.duration || playback.durationMs;
    var progress = playback.progress;
    if (!progress) {
      try {
        var audio = document.querySelector("audio");
        if (audio && audio.currentTime) progress = audio.currentTime * 1000;
      } catch (err) {}
    }
    return {
      data: data,
      track: data,
      id: id,
      name: data.name,
      duration: duration,
      currentTimestamp: progress,
      state: playback.playState,
      isPlaying: playback.playState === 1,
      originFromTrack: { track: { tid: id, data: data, duration: duration } }
    };
  }

  function initPlaybackTracking() {
    var tries = 0;
    var iv = setInterval(function () {
      var done = false;
      try {
        if (window.channel && typeof window.channel.registerCall === "function") {
          done = true;
          window.channel.registerCall("audioplayer.onLoad", function (audioId, meta) {
            playback.audioId = String(audioId === undefined ? "" : audioId);
            if (meta && meta.duration) playback.durationMs = Number(meta.duration) * 1000;
            fetchSongDetail(playbackSongId());
          });
          window.channel.registerCall("audioplayer.onPlayProgress", function (audioId, progress, loadProgress) {
            if (progress !== undefined && progress !== null && !isNaN(Number(progress))) {
              playback.progress = Number(progress);
            }
            if (loadProgress !== undefined && loadProgress !== null && !isNaN(Number(loadProgress))) {
              playback.loadProgress = Number(loadProgress);
            }
          });
          window.channel.registerCall("audioplayer.onPlayState", function (audioId, state, code) {
            if (typeof code === "number" && code) playback.playState = code;
            else if (typeof state === "number" && state) playback.playState = state;
          });
          fetchSongDetail(playbackSongId());
        }
      } catch (err) {}
      if (done || ++tries > 100) clearInterval(iv);
    }, 100);
  }
  initPlaybackTracking();

  // Warm the metadata cache for the current song even when no channel event
  // fired (playback resumed before the host registered its listeners).
  (function pollPlayback() {
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      try {
        var id = playbackSongId();
        if (id) fetchSongDetail(id);
        else resolveBarSong();
      } catch (err) {}
      if (tries > 100) clearInterval(iv);
    }, 3000);
  })();

  // BetterNCM's legacyNativeCmder compatibility shim. Plugins (LibSongInfo,
  // RuLyrics, LyricsIsland, Taskbar-Lyrics, PiPWindow...) register playback
  // callbacks through it; the NetEase page itself only exposes "channel".
  // appendRegisterCall("Load", "audioplayer", cb) maps onto the
  // "audioplayer.onLoad" channel event and so on.
  function installLegacyNativeCmder() {
    var tries = 0;
    var iv = setInterval(function () {
      var done = false;
      try {
        if (!window.legacyNativeCmder && window.channel && typeof window.channel.registerCall === "function") {
          var handlers = [];
          window.legacyNativeCmder = {
            appendRegisterCall: function (event, channelName, cb) {
              var mapped = String(channelName) + ".on" + String(event);
              try {
                window.channel.registerCall(mapped, cb);
                handlers.push({ mapped: mapped, cb: cb });
                return true;
              } catch (err) { return false; }
            },
            appendRemoveCall: function (event, channelName, cb) {
              for (var i = handlers.length - 1; i >= 0; i--) {
                if (handlers[i].cb === cb) handlers.splice(i, 1);
              }
              return true;
            },
            registerCall: function (name, cb) {
              try { window.channel.registerCall(name, cb); return true; }
              catch (err) { return false; }
            },
            call: function () {
              try { return window.channel.call.apply(window.channel, arguments); }
              catch (err) { return undefined; }
            }
          };
          done = true;
        }
      } catch (err) {}
      if (done || ++tries > 100) clearInterval(iv);
    }, 100);
  }
  installLegacyNativeCmder();

  var ncmApi = {
    getNCMVersion: function () { return String(ncmVersion).split(".").slice(0, 3).join("."); },
    getNCMFullVersion: function () { return ncmVersion; },
    getNCMPackageVersion: function () { return ncmVersion; },
    getNCMBuild: function () {
      var parts = String(ncmVersion).split(".");
      return parts.length > 3 ? parts.slice(3).join(".") : "";
    },
    openUrl: function (url) {
      url = String(url || "");
      if (!url) return;
      // The embedded CEF 72 page has no popup handling, so window.open is a
      // no-op here. Ask the host to open the default browser instead, and
      // keep window.open only as a last-resort fallback.
      try {
        betterncmFetch("/app/open_url?url=" + e(url)).then(function (r) {
          if (r.status !== 200) throw new Error("open_url " + r.status);
        }).catch(function () {
          try { window.open(url, "_blank"); } catch (err2) {}
        });
        return;
      } catch (err) {}
      try { window.open(url, "_blank"); } catch (err2) {}
    },
    getPlayingSong: function () { return playingSongObject(); },
    getPlaying: function () { return playingSongObject(); },
    // BetterNCM locates NetEase's internal closures through native memory
    // scanning. We answer the one function plugins actually need ("getPlaying")
    // from cached playback state and return null otherwise, so callers like
    // gk4-screen-music-bridge fall back to DOM based logic instead of throwing.
    findApiFunction: function (name) {
      if (String(name) === "getPlaying") return [playingSongObject, null];
      return null;
    },
    findNativeFunction: function () { return null; }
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
      // Plugins commonly read APP_CONF (DowngradeOK, LibSongInfo, AMLL) and
      // render with window.h / ReactDOM (RuLyrics, StyleSnippet) inside
      // onLoad. Those appear a beat after the playback footer, so wait for
      // them too (hard caps keep the old timing when they never show up).
      var elapsed = Date.now() - waitStart;
      var shellOk = appShellReady() || elapsed > 4000;
      var depsOk = (!!(window.h && window.f) && !!window.APP_CONF) || elapsed > 9000;
      if (shellOk && depsOk) {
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
  // The main app page carries a CSP meta; plugin-served sub documents
  // (DowngradeOK / StyleSnippet iframes via BETTERNCM_FILES_PATH) do not, and
  // re-injecting the whole plugin suite into them breaks their UI.
  if (!/<meta[^>]+Content-Security-Policy/i.test(html)) return html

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
  // NetEase's CSP meta whitelist does not include 127.0.0.1:<random port>.
  // Allow the current local bridge origin for every fetchable context so
  // plugin scripts, styles, images and BETTERNCM_FILES_PATH iframes load.
  let out_html = html
  if (/<meta[^>]+Content-Security-Policy/i.test(html)) {
    // NOTE: [^>]*? (not [^"]*?) is required to cross the http-equiv="..."
    // attribute boundary inside the meta tag.
    for (const dir of ["script-src", "style-src", "img-src", "media-src", "font-src", "frame-src", "child-src", "connect-src"]) {
      out_html = out_html.replace(
        new RegExp(`(Content-Security-Policy[^>]*?\\b${dir}\\s+)([^;"])`, "i"),
        (m, head, firstChar) => head.includes(api_info.base) ? m : head + api_info.base + " " + firstChar
      )
    }
  }
  infra.log(`[Chromatic Cloud] Injected ${current.length} plugins (${asset_count} assets) via HTTP loader`)
  return out_html.replace("<body", `${loader_tag}<body`)
})

infra.log(`[Chromatic Cloud] Plugin host ready, ${plugins.length} plugin(s) discovered at ${data_dir}`)
