# BetterNCM 全量插件实机测试报告

> 测试对象：Enlysure 源下载的 88 个 `.plugin` 包（Chromatic Cloud 自带的 `hello-cloud` 不计入）。  
> 测试环境：网易云音乐 3.1.46.205697（CEF Chrome/91）+ Chromatic Cloud 0.3.0 插件宿主；测试日期 2027-01-01。

## 方法

- 把全部 88 个 `.plugin` 放入 `packages/`，宿主解压到 `plugins_runtime/` 后按 `disabled.json` 分批启用（每批 12 个，自动带上 `requirements` 依赖闭包），共 8 批，再用补测子集复核依赖与失败项。
- 另挂一个探针插件（`plugins_dev/zz-all-probe`）监听 `error` / `unhandledrejection` / `console.error`，按资源文件名把异常归因到具体插件；每批启动后采样 13 秒，记录执行数、缺失插件与全部异常。
- 「通过」= 脚本执行且采样期间无归因到该插件的异常；「部分可用」= 加载正常但部分功能受限于未提供的宿主/原生能力；「失败」= 初始化或运行时抛错；「崩溃」= 导致渲染进程退出；「不支持」= 纯原生 DLL、无页面脚本。

## 汇总

| 结果 | 数量 |
| --- | --- |
| 通过 | 70 |
| 部分可用 | 8 |
| 失败 | 7 |
| 崩溃 | 1 |
| 不支持 | 2 |
| **合计** | **88** |

## 本轮测试发现并修复的宿主问题

1. **`hide: true` 的插件被误跳过**：`load_plugins()` 原本直接 `continue`，导致 PluginMarket、MoreHooks 永不加载，连带 RevivedSource 调 `PluginMarket.addTemporaryCustomSource` 失败。已改为正常加载（`hide` 只用于在插件列表里隐藏）。
2. **插件对象不是 EventTarget**：LibFrontendPlay 执行 `this.mainPlugin.dispatchEvent(...)`，crossfade-lfp 等监听 `loadedPlugins.LibFrontendPlay.addEventListener`。`__ccCreatePlugin` 改为 `Object.assign(new EventTarget(), {...})` 后，LibFrontendPlay 恢复导出、SimpleAudioVisualizer 无报错。
3. **补齐 `betterncm.ncm` 基础接口**：新增 `getNCMVersion` / `getNCMFullVersion` / `getNCMPackageVersion` / `getNCMBuild`（从 UA `NeteaseMusicDesktop/3.1.46.205697` 解析，兜底 `3.1.46`）、`openUrl`、`findApiFunction`（返回 `null`，让 gk4-screen-music-bridge 等回退 DOM 方案）。TinyNCM、HideLyric、DSTrans、OriginalCoverDL、gk4-screen-music-bridge 的版本读取恢复。
4. **`onAllPluginsLoaded` 失败日志补充插件名**（`plugin.onAllPluginsLoaded failed: <slug>`），便于定位。

## 第二轮补齐（2027-01-01，宿主运行时缺口）

首轮测试暴露的四个宿主能力缺口已在实机验证后补齐（探针插件直测 + 缺口插件逐个加载）：

1. **`betterncm.app.exec`**：原生侧新增 `/api/app/exec`（`CREATE_NO_WINDOW` 分离启动，返回 PID）。HideLyric（Rust 守护进程）、LogCleaner、InfLink（Discord RPC）恢复；`taskbar_lyrics_extension` 的命令行字体枚举实测跑通。
2. **`BETTERNCM_FILES_PATH` / `BETTERNCM_API_PORT`**：宿主把数据目录挂到本地桥静态服务，插件按 BetterNCM 习惯用 `FILES_PATH + 相对路径`（含反斜杠）拼 URL，静态处理器已做反斜杠/前导斜杠归一化；`API_PORT` 取桥端口。StyleSnippet、DowngradeOK（iframe 实测加载成功）、LiveSongPlayer 恢复；CSP 白名单同步扩展到 `style-src / img-src / media-src / font-src / frame-src / child-src / connect-src`。
3. **播放状态管线（`ncm.getPlayingSong` / `getPlaying` / `findApiFunction("getPlaying")`）**：注册 `audioplayer.onLoad / onPlayProgress / onPlayState` channel 事件缓存 audioId / 进度 / 状态；钩住页面 `fetch` / `XMLHttpRequest` 从 `song/lyric`、`song/detail` 请求捕获当前歌曲 id；再从播放条文本（`[data-testid="tid_minibar_title"]` + `.author`，剔除 VIP 标签）经 `/api/search/get` 解析兜底（归一化匹配「爱 请问怎么走」↔「爱，请问怎么走」这类标点差异），元数据经 `/api/v3/song/detail` 补全。实测返回完整 `{data:{id,name,artists,album,duration}}`。
4. **`legacyNativeCmder` 兼容层**：3.1.46 页面并不自带该全局（LyricsIsland / Taskbar-Lyrics / LibSongInfo 首轮实测 `not defined`），宿主现把它映射到 `channel.registerCall`（`appendRegisterCall("Load","audioplayer",cb)` → `audioplayer.onLoad`）。
5. **配套修复**：`onLoad` 触发时机改为等待 `APP_CONF` 与 React 桥（9s 上限），修复 DowngradeOK / LibSongInfo / AMLL / RuLyrics / StyleSnippet 在 onLoad 内引用它们报错；HTML 注入器跳过无 CSP meta 的子文档（插件 iframe 不再被二次注入整套插件）。

已知残留：播放进度（`currentTimestamp`）与播放状态（`state`）依赖 `audioplayer.*` 事件，实测该环境下原生事件不经过 `channel.registerCall` 分发（探针对照实验 0 事件），切歌/进度场景可能拿不到实时值；Apple Music-like lyrics 的动态歌词 Worker 被 CSP 拦截（`blob:` worker）。

## 仍未支持的宿主能力

| 缺口 | 受影响插件 | 说明 |
| --- | --- | --- |
| 原生 DLL 插件（`native_plugin`） | CrashFix、设置保存修复（不支持）；6K Labs、InfLink、InfLink-rs、NCM Tweaks、TaskBarLyrics（JS 可加载，原生部分不可用） | 宿主不加载 native_plugin |
| `audioplayer.*` 实时事件（进度 / 播放状态） | 依赖 `currentTimestamp` / `state` 的歌词同步类插件 | 歌曲元数据（id / 歌名 / 歌手）已可获取；实时进度在该客户端环境不经过 `channel.registerCall` 分发 |
| CSP `blob:` Worker | Apple Music-like lyrics 2.0 Beta（动态歌词） | 页面 CSP 未放行 `blob:` worker，AMLL 降级为主线程歌词 |

## 第三轮：失败插件逐个处置（2027-01-01）

对 7 个「失败」插件逐个下载源码分析 + 真机探针验证（三次探针：音量 DOM 采样、`window.less` 编译实测、补丁注入验证），处置结果：

| 插件 | 处置 | 根因与方案 |
| --- | --- | --- |
| Material You | **换官方 v3 fork** | 插件库已收录 `MaterialYouThemeNCMv3` v1.0.8（`ncm3-compatible`，全量表中即通过项），真机验证正常注入 |
| Ark Theme | **补丁版**（`compat-patches/ArkTheme.plugin`） | 根因：`StyleSnippet.addExternalSnippet` 是其 React 编辑器组件渲染时才赋值的闭包属性，本宿主 cc-core 面板不渲染它；另 RNP 设置项 `.rnp-checkbox` 不存在每秒抛 `addEventListener of undefined`。发现 StyleSnippet 包内自带 Less 4.1.3 编译器并挂到 `window.less`，补丁版直接 `window.less.render(theme.less)` 编译注入（真机实测 17.8KB → 688KB CSS 成功上屏），不再依赖编辑器 API |
| LyricBarBlur | **补丁版**（`compat-patches/LyricBarBlur.plugin`） | 根因：`localStorage.getItem("refined-now-playing-font-family")` 为 null（真机确认 RNP 不写该 key）直接 `.replace`。补丁一行兜底 `(... || "")`，验证轮全程零报错 |
| ActionEnhancement | **补丁版**（`compat-patches/ActionEnhancement.plugin`） | 根因：v2 音量元素 `.j-vol/.cmd-icon-volume` 已移除。真机探针发现 **3.1.46 原生已支持音量控件滚轮调音量**（无补丁时 `VolumnSlider_*` 滑块随滚轮 1→0.97→1），核心功能无需移植；补丁版只保留右键分享按钮复制歌曲 ID（加 null 防护），避免双重调节 |
| What's The Volume Percentage Now? | **补丁版**（`compat-patches/Whats-The-Volume-Percentage-Now.plugin`） | 根因：等待 v2 播放条 `.m-player` 超时。补丁版 hover `.cmd-icon-Volume3` 时图标原位显示百分比，数值实时读 v3 音量弹层 `VolumnSlider_* input[type=range]` 的 `aria-valuetext`（真机验证 `.cc-vol-percent` 挂载成功） |
| BeatSaver | **不修** | 全部功能绑定 v2 歌单 DOM（`.g-mn.one`、`.td.col.title`），v3 无对应物，防崩后无任何功能 |
| CppLyrics | **不修（原生类）** | 桌面歌词窗口由 5.6MB `bncm-plugin.dll` 渲染，JS 侧只喂数据（`currentLyrics` 由原生回调链产生）；本宿主不加载第三方原生 DLL（与 TaskBarLyrics 同类） |

补丁版源码与说明见 `compat-patches/README.md`。**最终计数：通过 70 / 部分可用 8 / 失败 2（BeatSaver、CppLyrics，均为结构性不可修复）/ 崩溃 1 / 原生不支持 2。**

## 插件与客户端版本不兼容（非宿主问题）

| 插件 | 现象 | 处置 |
| --- | --- | --- |
| Material You (`MaterialYouTheme`) | 依赖 NCM v2 的 `#main-player` / `#pri-skin-gride` / `#skin_default`，3.1.46 已移除 | 改用官方 `MaterialYouThemeNCMv3` fork |
| BeatSaver (`beat-saver`) | `onAllPluginsLoaded` 中 `MutationObserver.observe(null)`，选择器不存在 | 不修（v2 歌单 DOM 专用） |
| What's The Volume Percentage Now? | `No spk element found` | 补丁版见 `compat-patches/` |
| ActionEnhancement | `Cannot set property 'onmousewheel' of null`（v3 原生已内置音量滚轮） | 补丁版见 `compat-patches/` |
| LyricBarBlur | `Cannot read property 'replace' of null`（依赖的 LyricBar 加载正常） | 补丁版见 `compat-patches/` |
| CppLyrics | `currentLyrics is not defined`；窗口渲染在原生 DLL | 不修（原生类） |
| Play with Bilibili MV (`play-with-bilibili`) | **启用后播放器渲染进程崩溃退出**（内嵌 B 站 iframe），不建议安装 | — |

## 全量结果（88 个）

| 插件 | 版本 | slug | 依赖 | 结果 | 备注 |
| --- | --- | --- | --- | --- | --- |
| 6K Labs | 1.1.1 | `6k-labs` | InfLinkrs | 部分可用 | JS 层无报错（需依赖 InfLink-rs）；原生 6k-labs-native.dll 未加载，原生回调功能不可用 |
| ActionEnhancement | 0.1.9 | `actionenhancement` | — | 失败 | 运行时 `Cannot set property 'onmousewheel' of null`（依赖 NCM 旧 DOM）；v3 原生已内置音量滚轮，补丁版见 `compat-patches/` |
| Apple Music-like lyrics 2.0 Beta | 0.0.4 | `Apple-Musiclike-lyrics-2-0-Beta` | — | 部分可用 | `findApiFunction("getPlaying")` 已补齐、加载无报错；动态歌词 Worker 被 CSP 拦截（`blob:`），歌词降级主线程 |
| AppleNowPlaying | 0.6.0 | `AppleNowPlaying` | — | 通过 | — |
| BGEnhanced | 0.3.8 | `bgenhanced` | — | 通过 | — |
| BGEnhanced Extra | 0.4.0 | `BGEnhanced-Extra` | BGEnhanced | 通过 | — |
| BetterCloudSearch | 1.4 | `bettercloudsearch` | — | 通过 | — |
| CrashFix | 0.1.3 | `crashfix` | — | 不支持 | 纯原生 DLL 插件（CrashFix.dll，injects 为空），宿主不加载 native_plugin |
| LLM Trans | 0.7.2 | `DSTrans` | — | 通过 | — |
| DowngradeOK | 0.0.5 | `downgradeok` | — | 通过 | `BETTERNCM_FILES_PATH` 已实现，iframe 降级窗口实测加载成功 |
| FluentMusicCover | 1.1.4 | `fluentmusiccover` | list-scroll-fix | 通过 | — |
| FluentProgressBar | 1.0.3 | `fluentprogressbar` | — | 通过 | — |
| FluentProgressBar (优化版) | 1.0.5 | `FluentProgressBar-Optimized` | — | 通过 | — |
| FrontendPlay3 | 1.1.0 | `FrontendPlay3` | — | 通过 | — |
| GPT Trans | 0.4.1 | `GPTTrans` | RefinedNowPlaying | 通过 | — |
| HideLyric | 1.1.3 | `HideLyric` | — | 通过 | `app.exec` 已实现，Rust 守护进程可正常拉起（需安装 HideLyric 主程序） |
| HideScrollbar | 2.0.2 | `hidescrollbar` | — | 通过 | — |
| InfLink | 1.1.1 | `inflink` | — | 通过 | `app.exec` 已实现，Discord RPC 可启动；InfLink.dll 原生部分仍未加载 |
| InfLink-rs | 3.4.1 | `inflink-rs` | — | 部分可用 | JS 层无报错；原生 backend.dll 未加载，与客户端通信的原生通道不可用 |
| JapaneseFonts | 1.0.3 | `japanesefonts` | — | 通过 | — |
| LibEAPIRequest | 1.6.2 | `LibEAPIRequest` | — | 通过 | — |
| LibFrontendPlay | 1.1.0 | `libfrontendplay` | — | 通过 | 插件对象改为 EventTarget 后可正常导出并广播事件 |
| LiveSongPlayer | 0.1.7 | `livesongplayer` | — | 通过 | — |
| LogCleaner | 0.0.7 | `logcleaner` | — | 通过 | `app.exec` 已实现（日志清理命令为分离式隐藏窗口执行） |
| LyricBar | 0.3.6 | `LyricBar` | RefinedNowPlaying | 通过 | — |
| LyricBarBlur | 1.0.3 | `LyricBarBlur` | LyricBar | 失败 | 运行时 `Cannot read property 'replace' of null`；补丁版（localStorage 兜底）见 `compat-patches/` |
| LyricBarNext | 1.3.0 | `LyricBarNext` | — | 通过 | — |
| LyricsIsland | 1.0.1 | `LyricsIsland` | liblyric | 通过 | `getPlayingSong` 与 `legacyNativeCmder` 兼容层均已补齐 |
| MHY NotRelease | 1.3.5 | `MHYNotRelease` | — | 通过 | — |
| Material You | 2.9.0 | `MaterialYouTheme` | list-scroll-fix | 失败 | 依赖 NCM v2 旧 DOM（`#main-player` 等，3.1.46 已不存在），`MutationObserver.observe(null)` |
| Microrange | 0.1.0 | `microrange` | StylesheetLoader | 通过 | — |
| MikuPlugin | 0.1.2 | `MikuPlugin` | — | 通过 | — |
| MoTheme | 1.2.3 | `motheme` | StylesheetLoader, light-dark-theme-switcher, list-scroll-fix | 通过 | — |
| MoreHooks | 0.1.0 | `morehooks` | — | 通过 | 修复 `hide:true` 被误跳过后可加载 |
| NCMParametricEQ | 1.1.0 | `NCMParametricEQ` | FrontendPlay3 | 通过 | — |
| OBS 直播套件 | 1.4.1 | `OBSPlaybackSuite` | RefinedNowPlaying, MaterialYouTheme | 通过 | — |
| OriginalCoverDL | 0.1.1 | `OriginalCoverDL` | — | 通过 | — |
| PiPWindow | 0.6.2 | `PiPWindow` | liblyric | 通过 | — |
| PlaybackRate | 0.1.2 | `playbackrate` | — | 通过 | — |
| PluginMarket | 0.8.4 | `pluginmarket` | — | 通过 | 修复 `hide:true` 被误跳过后可加载 |
| RefinedNowPlaying | 2.19.5 | `refinednowplaying` | — | 通过 | — |
| RefinedNowPlayingNext | 3.1.5 | `refinednowplayingnext` | — | 通过 | — |
| RevisedSecondaryWindows | 0.4.3 | `RevisedSecondaryWindows` | — | 通过 | — |
| RevivedSource | 0.1.1 | `revivedsource` | — | 通过 | 依赖 PluginMarket，修复后可正常调用 `addTemporaryCustomSource` |
| RoundCornerNCM | 0.1.4 | `RoundCornerNCM` | — | 通过 | — |
| RuLyrics [支持11新/老任务栏] | 0.3.5 | `RuLyrics` | liblyric | 部分可用 | `findApiFunction("getPlaying")` 已补齐、onLoad 无报错；任务栏渲染依赖原生桥，歌词解析依赖 liblyric |
| 设置保存修复 | 1.0.1 | `SettingsSaveFix` | — | 不支持 | 纯原生 DLL 插件（settings_save_fix.dll，无任何 JS 注入） |
| SimpleAudioVisualizer | 0.1.3 | `SimpleAudioVisualizer` | LibFrontendPlay | 通过 | 依赖 LibFrontendPlay，补齐后无报错 |
| StyleSnippet | 0.2.2 | `stylesnippet` | — | 通过 | `BETTERNCM_FILES_PATH` 已实现，编辑器 iframe 可定位（onLoad 时 ReactDOM 已就绪） |
| StylesheetLoader | 0.1.3 | `stylesheetloader` | — | 通过 | — |
| 任务栏歌词 | 1.6.3 | `Taskbar-Lyrics` | liblyric | 部分可用 | `API_PORT` 与 `legacyNativeCmder` 已补齐；原生任务栏桥（端口-2）不存在，桌面端歌词输出不可用 |
| TinyNCM | 1.0.3 | `tinyncm` | — | 通过 | 已补 `betterncm.ncm.getNCMVersion` 后正常 |
| Transmission | 0.1.3 | `transmission` | StylesheetLoader | 通过 | — |
| Unbounded | 0.1.0 | `unbounded` | StylesheetLoader | 通过 | — |
| 可视化听歌排行 | 1.0.2 | `VisualRecord` | — | 通过 | — |
| 这首歌的封面是什么？ | 2.0.8 | `What-is-the-cover-of-this-music` | list-scroll-fix | 通过 | — |
| ZoomNCM | 0.2.0 | `ZoomNCM` | — | 通过 | — |
| AdvancedPlayBar | 1.3.0 | `advanced-playbar` | — | 通过 | — |
| AMLL WS Connector | 0.1.4 | `amll-ws-connector` | InfLinkrs | 通过 | — |
| Ark Theme | 0.2.11 | `ark-theme` | RefinedNowPlaying, StyleSnippet, light-dark-theme-switcher | 失败 | 依赖 StyleSnippet 编辑器 API（本宿主不渲染）；补丁版改用 `window.less` 编译注入，见 `compat-patches/` |
| ArtistAllSongs | 0.2.0 | `artist-all-songs` | — | 通过 | — |
| BeatSaver | 0.1.1 | `beat-saver` | — | 失败 | `onAllPluginsLoaded` 中 `MutationObserver.observe(null)`，选择器在 3.1.46 不存在 |
| CppLyrics ⚠ 开发中 ⚠ | 0.0.8 | `cpplyrics` | — | 失败 | `currentLyrics is not defined`（依赖客户端/原生上下文变量） |
| CrossFade LFP | 0.1.5 | `crossfade-lfp` | LibFrontendPlay | 部分可用 | EventTarget 修复后初始化通过，但回调中 `currentPlayer.duration` 报错（插件自身逻辑） |
| 日推本地记录30天 | 2.2.1 | `daily-recommend-history-30` | — | 通过 | — |
| EasyAudioVisualizer | 0.3.2 | `easy-audio-visualizer` | — | 通过 | — |
| ElainaTheme | 1.0.6 | `elaina-theme` | — | 通过 | — |
| GK4ScreenMusicBridge | 0.2.0 | `gk4-screen-music-bridge` | LibEAPIRequest, liblyric | 通过 | — |
| ←→0123456789JL+-,.↑↓FO | 0.2.0 | `keyboard-seek` | — | 通过 | — |
| LibLyric | 1.0.0 | `liblyric` | LibEAPIRequest | 通过 | — |
| LibSongInfo | 1.0.0 | `libsonginfo` | — | 通过 | `findApiFunction("getPlaying")` 返回 `[fn, ctx]` 元组，onLoad 正常 |
| 明/暗主题切换器 | 0.1.3 | `light-dark-theme-switcher` | — | 通过 | — |
| ListScrollFix | 0.1.0 | `list-scroll-fix` | — | 通过 | — |
| Material You Theme (NCM v3) | v1.0.8 | `material-u-theme-ncmv3` | — | 通过 | — |
| NCMCommentFilter | 0.2.5 | `ncm-comment-filter` | — | 通过 | — |
| NCM Tweaks | 0.4.4 | `ncm-tweaks` | — | 部分可用 | JS 层无报错；原生 backend.dll 未加载 |
| Play with Bilibili MV | 1.3.0 | `play-with-bilibili` | — | 崩溃 | 启用后网易云渲染进程直接退出（插件向页面嵌入 B 站 iframe 后崩溃），实测会中断当前界面；不建议安装 |
| ReLive | 0.6.0 | `relive-theme` | RefinedNowPlaying, StyleSnippet, list-scroll-fix | 通过 | — |
| 纯净分享链接 | 1.0.2 | `remove-tracking-attribute` | — | 通过 | — |
| RNP Video Background | 0.2.2 | `rnp-video-background` | RefinedNowPlayingNext | 通过 | — |
| Search on beatsaver | 0.1.0 | `search-on-beatsaver` | — | 通过 | — |
| Search on osu! | 0.7.2.7 | `search-on-osu` | — | 通过 | — |
| 找到这个歌手 | 0.0.2 | `search-this-singer` | — | 通过 | — |
| SimpleCSS | 1.0.0 | `simple-custom-css` | — | 通过 | — |
| 天际屏桌面歌词 | 0.1.1 | `skyline-lyric` | — | 通过 | 启动无报错 |
| TaskBarLyrics | 0.2.6 | `taskbar_lyrics_extension` | — | 部分可用 | JS 层无报错；原生 native.dll 未加载，桌面歌词窗口等原生功能不可用 |
| VocaloidInfo | 2.0.2 | `vocaloid-info` | — | 通过 | — |
| What's The Volume Percentage Now? | 0.1.0 | `what-is-the-volume-percentage-now` | — | 失败 | `No spk element found`（页面不存在该元素）；补丁版（v3 音量弹层读值）见 `compat-patches/` |
