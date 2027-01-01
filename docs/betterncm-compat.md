# BetterNCM 插件兼容性评估

> 数据来源：BetterNCM 官方源列表中的 `Enlysure` 源（`https://ncm.enlysure.com/plugins.json`，99 个插件，截至 2026-12-31），其中 88 个 `.plugin` 成功下载并逐个解析（11 个因网络中断未下载，见文末）。评估基于 Chromatic Cloud 0.3.0 的插件宿主（`dist/chromatic-cloud/scripts/00_plugin_host.js` 中的 `RUNTIME_BOOTSTRAP`）。
>
> **全量实机测试结果见 [`plugin-test-report.md`](plugin-test-report.md)**（2027-01-01，88 个 `.plugin` 分批实机加载并经三轮宿主补齐与兼容补丁处置，最终 **70 通过、8 部分可用、2 失败、1 致命崩溃、2 纯原生不支持**）。本文档保留首轮静态分析与缺口分级；下文表格中标注的「失败」为当时评估快照，不代表最终状态。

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
| BGEnhanced (`BGEnhanced`) | 通过（补齐后） | 需 `onLoad(fn)` 传入插件对象（`p.mainPlugin`）与页面全局 `h`（React JSX 工厂）；补齐后 `onLoad` 正常执行，`.BGEnhanced-BackgoundDom` 已挂载 |
| MoTheme (`MoTheme`) | 通过（补齐后） | 需 `onAllPluginsLoaded` 传入插件表、模块顶层 `this`、`plugin.pluginPath`、`plugin.getConfig/setConfig`、全局 `dom`；补齐后 `theme.css` 经 StylesheetLoader 加载成功（`#BetterNCM_StyleSheet_MoTheme` 17792 字节，`--MoTheme-bottomMusicBar_radius: 8px`，body 类 `MoTheme-bottomMusicBar_rainbowStrip` 生效），设置页正常渲染 17 个输入项 |
| MikuPlugin (`MikuPlugin`) | 部分通过（补齐后） | 需 `pluginPath` + 插件表；`StylesheetLoader.loadStylesheet` 调用成功并创建 `#BetterNCM_StyleSheet_miku-plugin`，但该插件包本身只带 `main-prod.js`/`menu.js`、未打包 `main-prod.css`，所以样式内容为空（非宿主问题） |
| Material You (`MaterialYouTheme`) | 失败（插件与客户端版本不兼容） | 实测网易云 3.1.46 不存在 `#main-player`、`#pri-skin-gride`、`#skin_default`（NCM v2 旧 DOM），插件在 `onLoad` 中 `MutationObserver.observe(null)` 抛错，与宿主触发时机无关；补宿主无法解决 |
| BetterCloudSearch (`BetterCloudSearch`) | 部分通过（补齐后） | 补齐 `betterncm.app.getSucceededHijacks()`（返回 `[]`）后不再抛 TypeError，插件仅在控制台记录 hijack 未成功提示 |

18 个实测插件里 13 个通过、1 个部分通过（BetterCloudSearch）、4 个失败；4 个失败全部指向宿主回调约定而非插件本身。下表与 A 级表为**首轮评估当时的快照**，这 4 个缺口随后均已补齐，最终逐项结果以 `plugin-test-report.md` 为准。

## A 级：零改动可用（29 个）

| 插件 | 标识 | ★ | 类型 | 依赖 | 实测 |
| --- | --- | --- | --- | --- | --- |
| Material You | `MaterialYouTheme` | 123 | theme | list-scroll-fix | 已处置（换用 v3 fork，见 compat-patches） |
| BGEnhanced | `BGEnhanced` | 26 |  | — | 通过（补齐后） |
| MoTheme | `MoTheme` | 25 | theme | StylesheetLoader, light-dark-theme-switcher, list-scroll-fix | 通过（补齐后） |
| DowngradeOK | `DowngradeOK` | 22 |  | — | 通过 |
| JapaneseFonts | `JapaneseFonts` | 18 |  | — | 通过 |
| RevivedSource | `RevivedSource` | 16 | extension | — | 通过 |
| MikuPlugin | `MikuPlugin` | 11 | extension | — | 部分通过（包内缺 CSS） |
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

> 首轮实测 A 级里失败的 4 个（BGEnhanced、MoTheme、MikuPlugin、MaterialYouTheme）中，前 3 个属于宿主回调约定问题并已补齐；MaterialYouTheme 依赖 NCM v2 旧 DOM，改用官方 v3 fork。见「根因与修复优先级」和 `plugin-test-report.md`。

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

## 运行时补齐（2027-01-01）

在 `dist/chromatic-cloud/scripts/00_plugin_host.js` 的 `RUNTIME_BOOTSTRAP` / 资源包装器中补齐了下表中的 P0、P1 与两项 P2，并由 `cc-core` 的插件设置页配合支持 `onConfig(tools)`：

| 项目 | 实现 |
| --- | --- |
| `onLoad(fn)` 传参 | `item.fn.call(plugin, plugin)`：`this` 与第一个参数都是插件对象，`this.mainPlugin` / `p.mainPlugin` 均可用 |
| `onAllPluginsLoaded(fn)` 传参 | `fn.call(plugin, window.loadedPlugins)`：插件表同时按 slug 与插件名索引 |
| 模块顶层 `this` | 生成的插件资源包装器改为 `.call(plugin, plugin, betterncm, loadedPlugins)`，`StylesheetLoader` 的 `this.loadStylesheet = ...` 挂到插件对象上 |
| `plugin.pluginPath` | 宿主 `load_plugins` 把插件目录绝对路径写入 manifest，运行时挂到 `plugin.pluginPath`（无尾部分隔符，可直接 `${pluginPath}/theme.css`） |
| `plugin.getConfig/setConfig` | 同步读写，按插件存于 `<数据目录>\plugin_config\<slug>.json`（经同步 fs 桥写入，不受 URL 长度限制；保留布尔/数字/对象类型，未设置时返回默认值） |
| `betterncm.app.getSucceededHijacks()` | 返回 `Promise.resolve([])`（宿主不改原生模板，诚实降级不抛错） |
| React JSX 桥 | 全局 `window.h = React.createElement`、`window.f = React.Fragment`，轮询等待网易云暴露 `window.React` 后挂载（BGEnhanced 依赖） |
| 全局 `dom` | `window.dom = betterncm.utils.dom`，并修复 `dom(tag, settings, ...children)` 子节点从第 3 个参数开始（原实现从第 4 个开始会吞掉首个子节点） |
| `onConfig(tools)` | `cc-core` 设置页现在向 `onConfig` 回调传入 `{ container, makeBtn, makeInput }`，返回的 DOM 会挂到面板内；旧 `({ container })` 写法保持不变 |
| 触发时机 | `onLoad` / `onAllPluginsLoaded` 等 `#root` 有内容且底部 `footer`（或 `.brt` / `DefaultBarWrapper_`）出现后再触发，4 秒超时兜底；实测内置插件启动时 `onLoad` 仅从脚本加载完成推迟约 0.3 秒（React/ReactDOM ≈1.8s、footer ≈1.8s、`DefaultBarWrapper_` ≈3.6s） |

实测（网易云 3.1.46，测试包放 `packages/` 自动解压）：BGEnhanced、MoTheme 由失败转为可用；MikuPlugin 可加载（其包内缺 CSS）；BetterCloudSearch 不再抛错；MaterialYouTheme 仍失败但原因确认为插件依赖 NCM v2 旧 DOM（`#main-player` / `#pri-skin-gride` / `#skin_default` 均不存在），不是宿主缺口。内置插件（cc-core / cc-skin 等）在该改动下无控制台错误。

2027-01-01 第二轮补齐：`betterncm.ncm` 全套（`getPlayingSong` / `getPlaying` / `findApiFunction("getPlaying")` / `findNativeFunction` / `openUrl`）、`legacyNativeCmder` 兼容层、全局 `BETTERNCM_API_PORT` / `BETTERNCM_FILES_PATH`、`betterncm.app.exec`（见下节与 `plugin-test-report.md` 第二轮补齐）。2027-01-01 第三轮补齐：CEF 72 的 `structuredClone` / `Object.hasOwn` / `Array.prototype.at` polyfill，`onConfig(tools)` 的 `makeSelect` / `makeCheckbox` / `makeText`，并将 4 个兼容补丁随发行包附带于 `compat-patches/`。

仍未补齐：`betterncm_native.audio` FFT（影响 Apple Music-like lyrics / FrontendPlay3 等依赖原生频谱的插件）与第三方原生 DLL 插件（`native_plugin` 桥）。

## 根因与修复优先级

> 下表保留评估当时的缺口记录；P0、P1 以及 P2 中 `onAllPluginsLoaded` 时机 / `onConfig` tools / CEF 72 ES2022 polyfill 已于 2027-01-01 补齐（见上节），其余 P2/P3 仍未实现。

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
| P2（已补齐） | `betterncm.ncm` 其余能力（`getPlayingSong` / `getPlaying` / `findApiFunction` / `findNativeFunction` / `getNCMVersion`） | 2027-01-01 补齐：channel 事件 + 网络钩子 + 播放条搜索兜底 | 任务栏歌词、LyricsIsland、GPTTrans、LibSongInfo、OBS 直播套件、HideLyric、ZoomNCM 等 | 见 `plugin-test-report.md` 第二轮补齐 |
| P2 | `onConfig` 只支持 `{container}` 约定 | 不支持 BetterNCM 1.x 的 `onConfig(tools)`（`makeBtn` / `makeInput` 返回 DOM） | StylesheetLoader、MoTheme 等主题的设置页 | 在 `showConfig` 里检测回调返回值并兼容 `tools` 参数 |
| P2 | `onAllPluginsLoaded` 触发时机偏早 | 在 `DOMContentLoaded` 即触发，网易云播放栏尚未挂载 | MaterialYouTheme、以及所有在 onLoad 里直接操作播放栏 DOM 的插件 | 触发前等 `#root` 渲染或 `.brt` 出现（带 2–3 秒超时兜底） |
| P2 | `betterncm_native.audio`（FFT）缺失 | 无 | Apple Music-like lyrics、LibFrontendPlay、FrontendPlay3 | 需要宿主侧提供频谱数据 |
| P3 | 原生插件 `native_plugin.call` | 桩实现返回 `undefined` | 9 个原生插件（InfLink、InfLink-rs、6K Labs、CppLyrics、RuLyrics、NCM Tweaks 等）及依赖 InfLink 的 AMLL、类苹果歌词等 | 属于 DLL 级插件，需要单独的 native 插件加载器，短期不做 |
| P2（已补齐） | `betterncm.app.exec` 被禁用 | 2027-01-01 实现：`/api/app/exec` 分离启动返回 PID | HideLyric、LogCleaner、InfLink、taskbar_lyrics_extension 等 | 原生侧 CreateProcess，`CREATE_NO_WINDOW`，受 API key 保护 |

## CEF 91 语法 / 样式限制

- `structuredClone`（Chrome 98+）：AppleNowPlaying 直接调用，会在加载时报未定义。
- `Object.hasOwn`（Chrome 93+）：StyleSnippet、VocaloidInfo。
- `Array.prototype.at`（Chrome 92+）：ArtistAllSongs。
- CSS `:has()`（Chrome 105+）在 CEF 91 不可用；`gap`/`inset`/`aspect-ratio` 可用（已实测）。

## 未覆盖范围

- 11 个包因下载中断未分析：`BGEnhanced-ExtraII`、`ncm-better-mv`、`FuriganaapifixedJanpaneseFonts`、`LibOpenCC`、`md3e-glass-theme`、`MiniLyrics`、`RefinedNowPlaying-Enhanced`、`jp-furigana`、`jp-furigana-plus`、`ncm-yotiman`、`yySyncNCM`。
- 只验证了「能否无报错加载」，未逐个人工确认界面效果；主题类插件（MaterialYouTheme、MoTheme 等）会与 `cc-skin` 的背景/毛玻璃样式叠加，实际观感需单独确认。
- 静态扫描基于正则匹配 `betterncm.xxx`，解构写法（`const { ncm } = betterncm`）会被归到 `betterncm.ncm` 键下，已计入。
