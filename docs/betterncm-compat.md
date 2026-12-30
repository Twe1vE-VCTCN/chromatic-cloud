# BetterNCM 插件兼容性评估

> 数据来源：BetterNCM 官方源列表中的 `Enlysure` 源（`https://ncm.enlysure.com/plugins.json`，99 个插件，截至 2026-12-31），其中 88 个 `.plugin` 成功下载并逐个解析（11 个因网络中断未下载，见文末）。评估基于 Chromatic Cloud 0.3.0 的插件宿主（`dist/chromatic-cloud/scripts/00_plugin_host.js` 中的 `RUNTIME_BOOTSTRAP`）。

## 方法与分级

- **静态分析**：解压每个 `.plugin`，读取 `manifest.json`，把所有 JS 中的 `betterncm.*` / `betterncm_native.*` 调用与运行时实现的 API 逐一对比；同时检查 Chromium 91（网易云 CEF 72 内核）不支持的语法与 CSS。
- **依赖传递**：`requirements` 指向的依赖插件若不可用，则依赖方一并降级。
- **实机验证**：把 18 个候选 `.plugin` 放进 `%USERPROFILE%\.chromatic\cloudmusic.exe\packages\`，加一个探针插件收集 `console.error` / `window.onerror` / `unhandledrejection` 与已加载插件清单，真实启动网易云音乐 3.1.46 两轮验证；客户端 UA 为 `Chrome/91.0.4472.164 NeteaseMusicDesktop/3.1.46.205697`。
- 分级：**A** = 静态无缺失 API、无语法风险，零改动应可用；**B** = 补齐 1 类以上运行时能力后可用；**C** = 依赖原生 DLL / 无页面注入，当前架构无法加载。

## 实机验证结果

| 插件 | 结果 | 说明 |
| --- | --- | --- |
| ListScrollFix (`list-scroll-fix`) | 通过 | 无报错 |
| RoundCornerNCM (`RoundCornerNCM`) | 通过 | 无报错（`setRoundedCorner` 为桩实现） |
| FluentProgressBar (`FluentProgressBar`) | 通过 | 无报错 |
| JapaneseFonts (`JapaneseFonts`) | 通过 | 无报错 |
| What's The Volume Percentage Now? (`what-is-the-volume-percentage-now`) | 通过 | 无报错 |
| SimpleCSS (`simple-custom-css`) | 通过 | 无报错（`readConfig`/`writeConfig` 正常） |
| HideScrollbar (`HideScrollbar`) | 通过 | 无报错 |
| 明/暗主题切换器 (`light-dark-theme-switcher`) | 通过 | 无报错 |
| keyboard-seek (`keyboard-seek`) | 通过 | 无报错 |
| StylesheetLoader (`StylesheetLoader`) | 通过 | 无报错 |
| PlaybackRate (`PlaybackRate`) | 通过 | 无报错 |
| AdvancedPlayBar (`advanced-playbar`) | 通过 | 无报错（`startup_script` 被当作页面脚本注入，内容为空操作） |
| EasyAudioVisualizer (`easy-audio-visualizer`) | 通过 | 无报错 |
| BGEnhanced (`BGEnhanced`) | 失败 | `onLoad` 回调没有收到插件对象：`_selfPlugin.mainPlugin` 抛 `Cannot read property 'mainPlugin' of undefined` |
| MoTheme (`MoTheme`) | 失败 | `onAllPluginsLoaded` 回调没有收到已加载插件表：`plugins.StylesheetLoader` 为 undefined |
| MikuPlugin (`MikuPlugin`) | 失败 | 同 MoTheme（依赖 `plugins.StylesheetLoader`，且需要 `plugin.pluginPath` 拼 CSS 路径） |
| Material You (`MaterialYouTheme`) | 失败 | `onAllPluginsLoaded` 触发时播放栏尚未挂载，`MutationObserver.observe(null)` 报 `parameter 1 is not of type Node` |
| BetterCloudSearch (`BetterCloudSearch`) | 未通过 | 加载无报错，但调用了缺失的 `betterncm.app.getSucceededHijacks()`（在 Promise 链内，失败被吞） |

18 个实测插件里 13 个通过、1 个部分通过（BetterCloudSearch）、4 个失败；4 个失败全部指向宿主回调约定而非插件本身。

## A 级：零改动可用（29 个）

| 插件 | 标识 | ★ | 类型 | 依赖 | 实测 |
| --- | --- | --- | --- | --- | --- |
| Material You | `MaterialYouTheme` | 123 | theme | list-scroll-fix | 失败 |
| BGEnhanced | `BGEnhanced` | 26 |  | — | 失败 |
| MoTheme | `MoTheme` | 25 | theme | StylesheetLoader, light-dark-theme-switcher, list-scroll-fix | 失败 |
| DowngradeOK | `DowngradeOK` | 22 |  | — | 未测 |
| JapaneseFonts | `JapaneseFonts` | 18 |  | — | 通过 |
| RevivedSource | `RevivedSource` | 16 | extension | — | 未测 |
| MikuPlugin | `MikuPlugin` | 11 | extension | — | 失败 |
| 这首歌的封面是什么？ | `What-is-the-cover-of-this-music` | 9 | extension | list-scroll-fix | 未测 |
| RoundCornerNCM | `RoundCornerNCM` | 7 |  | — | 通过 |
| AdvancedPlayBar | `advanced-playbar` | 7 | extension | — | 通过 |
| Material You Theme (NCM v3) | `material-u-theme-ncmv3` | 7 | theme | — | 未测 |
| ListScrollFix | `list-scroll-fix` | 6 | lib | — | 通过 |
| FluentProgressBar | `FluentProgressBar` | 6 |  | — | 通过 |
| ←→0123456789JL+-,.↑↓FO | `keyboard-seek` | 5 |  | — | 通过 |
| BGEnhanced Extra | `BGEnhanced-Extra` | 3 | extension | BGEnhanced | 未测 |
| PlaybackRate | `PlaybackRate` | 3 |  | — | 通过 |
| 纯净分享链接 | `remove-tracking-attribute` | 3 |  | — | 未测 |
| 可视化听歌排行 | `VisualRecord` | 2 | extension | — | 未测 |
| SimpleCSS | `simple-custom-css` | 1 | extension | — | 通过 |
| What's The Volume Percentage Now? | `what-is-the-volume-percentage-now` | 1 |  | — | 通过 |
| ActionEnhancement | `ActionEnhancement` |  |  | — | 未测 |
| HideScrollbar | `HideScrollbar` |  | extension | — | 通过 |
| StylesheetLoader | `StylesheetLoader` |  | lib | — | 通过 |
| Microrange | `Microrange` |  | theme | StylesheetLoader | 未测 |
| 明/暗主题切换器 | `light-dark-theme-switcher` |  | framework | — | 通过 |
| MoreHooks | `MoreHooks` |  |  | — | 未测 |
| Transmission | `Transmission` |  | theme | StylesheetLoader | 未测 |
| Unbounded | `Unbounded` |  | theme | StylesheetLoader | 未测 |
| EasyAudioVisualizer | `easy-audio-visualizer` |  | extension | — | 通过 |

> A 级里实测失败的 4 个（BGEnhanced、MoTheme、MikuPlugin、MaterialYouTheme）都属于宿主回调约定问题，见「根因与修复优先级」。

## B 级：补齐运行时能力后可用（50 个）

| 插件 | 标识 | ★ | 卡点 |
| --- | --- | --- | --- |
| RefinedNowPlaying | `RefinedNowPlaying` | 445 | 缺 app.exec/app.getSucceededHijacks/cpp_side_inject_feature_disabled/ncm.getNCMVersion/ncm.getPlaying/remove |
| 任务栏歌词 | `Taskbar-Lyrics` | 155 | 缺 app.exec/ncm.getPlayingSong; 依赖不可用:liblyric |
| RefinedNowPlayingNext | `RefinedNowPlayingNext` | 52 | 缺 app.exec/app.getSucceededHijacks/cpp_side_inject_feature_disabled/ncm.getNCMVersion/remove |
| ElainaTheme | `elaina-theme` | 33 | 缺 ncm.openUrl |
| LyricBar | `LyricBar` | 21 | 依赖不可用:RefinedNowPlaying |
| PiPWindow | `PiPWindow` | 19 | 缺 app.exec/ncm.getPlayingSong/ncm.openUrl; 依赖不可用:liblyric |
| AppleNowPlaying | `AppleNowPlaying` | 18 | 语法:structuredClone |
| LyricsIsland | `LyricsIsland` | 16 | 缺 ncm.getPlayingSong; 依赖不可用:liblyric |
| LibLyric | `liblyric` | 14 | 依赖不可用:LibEAPIRequest |
| SimpleAudioVisualizer | `SimpleAudioVisualizer` | 12 | 依赖不可用:LibFrontendPlay |
| Search on osu! | `search-on-osu` | 12 | 缺 app.exec/ncm.getPlayingSong |
| GPT Trans | `GPTTrans` | 10 | 缺 ncm.getPlaying; 依赖不可用:RefinedNowPlaying |
| StyleSnippet | `StyleSnippet` | 10 | 缺 stylesnippets.snippetsConfig; 语法:hasOwn |
| Play with Bilibili MV | `play-with-bilibili` | 10 | 缺 ncm.findApiFunction |
| ReLive | `relive-theme` | 10 | 缺 stylesnippets.snippetsConfig; 依赖不可用:RefinedNowPlaying,StyleSnippet |
| AMLL WS Connector | `amll-ws-connector` | 9 | 依赖不可用:InfLinkrs |
| LibFrontendPlay | `LibFrontendPlay` | 8 | 缺 app.getSucceededHijacks/isMRBNCM/native.audio |
| TinyNCM | `TinyNCM` | 8 | 缺 ncm.getNCMVersion/tinyncm.colors/tinyncm.custom/tinyncm.font/tinyncm.minify |
| MHY NotRelease | `MHYNotRelease` | 7 | 缺 app.exec/ncm.openUrl |
| RevisedSecondaryWindows | `RevisedSecondaryWindows` | 7 | 缺 ncm.openUrl |
| Ark Theme | `ark-theme` | 7 | 依赖不可用:RefinedNowPlaying,StyleSnippet |
| CrossFade LFP | `crossfade-lfp` | 7 | 依赖不可用:LibFrontendPlay |
| LyricBarBlur | `LyricBarBlur` | 6 | 缺 ncm.openUrl; 依赖不可用:LyricBar |
| VocaloidInfo | `vocaloid-info` | 6 | 缺 ncm.openUrl; 语法:hasOwn |
| ArtistAllSongs | `artist-all-songs` | 5 | 缺 ncm.openUrl; 语法:at() |
| LibSongInfo | `libsonginfo` | 5 | 缺 ncm.findApiFunction |
| 找到这个歌手 | `search-this-singer` | 5 | 缺 app.exec |
| LibEAPIRequest | `LibEAPIRequest` | 3 | 缺 $/ncm.findApiFunction |
| OBS 直播套件 | `OBSPlaybackSuite` | 3 | 缺 app.exec/ncm.getPlaying/ncm.getPlayingSong/ncm.openUrl; 依赖不可用:RefinedNowPlaying |
| BetterCloudSearch | `BetterCloudSearch` | 2 | 缺 app.getSucceededHijacks |
| FluentMusicCover | `FluentMusicCover` | 2 | 缺 app.getSucceededHijacks |
| HideLyric | `HideLyric` | 2 | 缺 app.exec/ncm.getNCMVersion/ncm.getPlayingSong/ncm.openUrl |
| ZoomNCM | `ZoomNCM` | 2 | 缺 app.exec/ncm.openUrl |
| BeatSaver | `beat-saver` | 2 | 缺 ncm.openUrl |
| LLM Trans | `DSTrans` | 1 | 缺 app.exec/ncm.getNCMVersion/ncm.getPlaying/ncm.openUrl |
| FluentProgressBar (优化版) | `FluentProgressBar-Optimized` | 1 | 缺 ncm.openUrl |
| LiveSongPlayer | `LiveSongPlayer` | 1 | 缺 ncm.findNativeFunction/ncm.getPlaying |
| OriginalCoverDL | `OriginalCoverDL` | 1 | 缺 ncm.getNCMVersion/ncm.openUrl |
| PluginMarket | `PluginMarket` | 1 | 缺 app.exec/microblock.cc/ncm.getNCMVersion/reload |
| NCMCommentFilter | `ncm-comment-filter` | 1 | 缺 ncm.openUrl |
| RNP Video Background | `rnp-video-background` | 1 | 缺 app.exec; 依赖不可用:RefinedNowPlayingNext |
| 天际屏桌面歌词 | `skyline-lyric` | 1 | 缺 app.exec/ncm/ncm.getPlayingSong/ncm.openUrl |
| Apple Music-like lyrics 2.0 Beta | `Apple-Musiclike-lyrics-2-0-Beta` |  | 缺 isMRBNCM/native.app/native.audio/native.audio.acquireFFTData/native.audio.releaseFFTData/native.fs/ncm.findApiFunction/ncm.openUrl/reload |
| FrontendPlay3 | `FrontendPlay3` |  | 缺 isMRBNCM/native.app/native.audio/native.fs/ncm/ncm.openUrl |
| LogCleaner | `LogCleaner` |  | 缺 app.exec |
| LyricBarNext | `LyricBarNext` |  | 缺 ncm.openUrl |
| NCMParametricEQ | `NCMParametricEQ` |  | 缺 ncm/ncm.openUrl; 依赖不可用:FrontendPlay3 |
| 日推本地记录30天 | `daily-recommend-history-30` |  | 缺 ncm/ncm.openUrl |
| GK4ScreenMusicBridge | `gk4-screen-music-bridge` |  | 缺 ncm.openUrl; 依赖不可用:LibEAPIRequest,liblyric |
| Search on beatsaver | `search-on-beatsaver` |  | 缺 app.exec/ncm.getPlayingSong |

## C 级：原生插件，当前无法加载（9 个）

| 插件 | 标识 | ★ | 原因 |
| --- | --- | --- | --- |
| InfLink-rs | `InfLinkrs` | 200 | 需要 `native_plugin` 原生桥 |
| InfLink | `InfLink` | 62 | 需要 `native_plugin` 原生桥 |
| CppLyrics ⚠ 开发中 ⚠ | `cpplyrics` | 16 | 需要 `native_plugin` 原生桥 |
| 6K Labs | `6k-labs` | 15 | 需要 `native_plugin` 原生桥 |
| RuLyrics [支持11新/老任务栏] | `RuLyrics` | 14 | 需要 `native_plugin` 原生桥 |
| CrashFix | `CrashFix` | 2 | 无页面注入资源（纯 DLL） |
| NCM Tweaks | `ncm-tweaks` | 2 | 需要 `native_plugin` 原生桥 |
| TaskBarLyrics | `taskbar_lyrics_extension` | 2 | 需要 `native_plugin` 原生桥 |
| 设置保存修复 | `SettingsSaveFix` | 1 | 无页面注入资源（纯 DLL） |

## 根因与修复优先级

按「改动量 / 解锁数量」排序：

| 优先级 | 缺口 | 现状 | 影响的插件 | 修复思路 |
| --- | --- | --- | --- | --- |
| P0 | `plugin.onLoad(fn)` 回调没有参数 | `fire()` 里 `fn.call(plugin)`，插件拿到的第一个参数是 `undefined` | BGEnhanced、及所有写 `plugin.onLoad(p => p.mainPlugin ...)` 的插件 | `fire()` 改为 `fn.call(p, p)` |
| P0 | `plugin.onAllPluginsLoaded(fn)` 回调没有参数 | 同上，插件拿不到 `plugins.StylesheetLoader` 这类依赖句柄 | MoTheme、MikuPlugin、全部依赖 StylesheetLoader 的主题 | 回调传 `loadedPlugins`（已同时按 slug 与插件名索引） |
| P0 | 插件模块顶层 `this` 不是插件对象 | 包装器以普通函数调用，`(function(plugin, ...){...})(...)` 的 `this` 是 `window`，StylesheetLoader 用 `this.loadStylesheet = ...` 注册接口会挂到 window 上 | StylesheetLoader 及全部依赖链 | 包装器改为 `.call(plugin, plugin, betterncm, loadedPlugins)` |
| P1 | 没有 `plugin.pluginPath` | 插件对象上没有该属性 | MoTheme、MikuPlugin 等用 `${this.pluginPath}/theme.css` 读 CSS 的插件 | 宿主在 `__cc_host.json` 的 manifest 里带上插件目录绝对路径，运行时挂到 `plugin.pluginPath` |
| P1 | 没有 `plugin.getConfig/setConfig` | 插件对象缺少两个同步读写方法（StylesheetLoader 在设置界面同步读取） | MoTheme 等主题设置、所有 BetterNCM 风格设置界面 | 提供基于 `/app/read_config`、`/app/write_config` 的同步版本（走 `betterncm_native.app`） |
| P1 | `betterncm.app.getSucceededHijacks()` 缺失 | 调用抛 TypeError（常在 Promise 里被吞） | BetterCloudSearch、FluentMusicCover、RefinedNowPlaying 系列 | 返回 `Promise.resolve([])` 或宿主记录自己的 hijack 列表 |
| P1 | `betterncm.ncm.openUrl` 缺失 | 26 个插件调用 `betterncm.ncm`，其中最普及的是 `openUrl` | elaina-theme、RevisedSecondaryWindows、LyricBarBlur、BeatSaver、OriginalCoverDL、NCMCommentFilter 等 | 先补 `ncm.openUrl`（`window.open` 或宿主打开外部浏览器），可单独解锁十余个 |
| P2 | `betterncm.ncm` 其余能力（`getPlayingSong` / `getPlaying` / `findApiFunction` / `findNativeFunction` / `getNCMVersion`） | `betterncm.ncm` 整体不存在 | 任务栏歌词、LyricsIsland、GPTTrans、Play with Bilibili、LibSongInfo、OBS 直播套件、HideLyric、ZoomNCM 等 | 需要接网易云内部 `channel` / `window.ctl.player`，`getNCMVersion` 可先返回 `3.1.46`，`openUrl` 先落地 |
| P2 | `onConfig` 只支持 `{container}` 约定 | 不支持 BetterNCM 1.x 的 `onConfig(tools)`（`makeBtn` / `makeInput` 返回 DOM） | StylesheetLoader、MoTheme 等主题的设置页 | 在 `showConfig` 里检测回调返回值并兼容 `tools` 参数 |
| P2 | `onAllPluginsLoaded` 触发时机偏早 | 在 `DOMContentLoaded` 即触发，网易云播放栏尚未挂载 | MaterialYouTheme、以及所有在 onLoad 里直接操作播放栏 DOM 的插件 | 触发前等 `#root` 渲染或 `.brt` 出现（带 2–3 秒超时兜底） |
| P2 | `betterncm_native.audio`（FFT）缺失 | 无 | Apple Music-like lyrics、LibFrontendPlay、FrontendPlay3 | 需要宿主侧提供频谱数据 |
| P3 | 原生插件 `native_plugin.call` | 桩实现返回 `undefined` | 9 个原生插件（InfLink、InfLink-rs、6K Labs、CppLyrics、RuLyrics、NCM Tweaks 等）及依赖 InfLink 的 AMLL、类苹果歌词等 | 属于 DLL 级插件，需要单独的 native 插件加载器，短期不做 |
| 设计如此 | `betterncm.app.exec` 被禁用 | 返回 rejected Promise | 18 个插件调用（含 `exec` 打开外部程序的场景） | 安全取舍，可按插件白名单放开 |

## CEF 91 语法 / 样式限制

- `structuredClone`（Chrome 98+）：AppleNowPlaying 直接调用，会在加载时报未定义。
- `Object.hasOwn`（Chrome 93+）：StyleSnippet、VocaloidInfo。
- `Array.prototype.at`（Chrome 92+）：ArtistAllSongs。
- CSS `:has()`（Chrome 105+）在 CEF 91 不可用；`gap`/`inset`/`aspect-ratio` 可用（已实测）。

## 未覆盖范围

- 11 个包因下载中断未分析：`BGEnhanced-ExtraII`、`ncm-better-mv`、`FuriganaapifixedJanpaneseFonts`、`LibOpenCC`、`md3e-glass-theme`、`MiniLyrics`、`RefinedNowPlaying-Enhanced`、`jp-furigana`、`jp-furigana-plus`、`ncm-yotiman`、`yySyncNCM`。
- 只验证了「能否无报错加载」，未逐个人工确认界面效果；主题类插件（MaterialYouTheme、MoTheme 等）会与 `cc-skin` 的背景/毛玻璃样式叠加，实际观感需单独确认。
- 静态扫描基于正则匹配 `betterncm.xxx`，解构写法（`const { ncm } = betterncm`）会被归到 `betterncm.ncm` 键下，已计入。
