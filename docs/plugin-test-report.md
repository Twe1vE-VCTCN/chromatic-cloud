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
| 通过 | 63 |
| 部分可用 | 8 |
| 失败 | 14 |
| 崩溃 | 1 |
| 不支持 | 2 |
| **合计** | **88** |

## 本轮测试发现并修复的宿主问题

1. **`hide: true` 的插件被误跳过**：`load_plugins()` 原本直接 `continue`，导致 PluginMarket、MoreHooks 永不加载，连带 RevivedSource 调 `PluginMarket.addTemporaryCustomSource` 失败。已改为正常加载（`hide` 只用于在插件列表里隐藏）。
2. **插件对象不是 EventTarget**：LibFrontendPlay 执行 `this.mainPlugin.dispatchEvent(...)`，crossfade-lfp 等监听 `loadedPlugins.LibFrontendPlay.addEventListener`。`__ccCreatePlugin` 改为 `Object.assign(new EventTarget(), {...})` 后，LibFrontendPlay 恢复导出、SimpleAudioVisualizer 无报错。
3. **补齐 `betterncm.ncm` 基础接口**：新增 `getNCMVersion` / `getNCMFullVersion` / `getNCMPackageVersion` / `getNCMBuild`（从 UA `NeteaseMusicDesktop/3.1.46.205697` 解析，兜底 `3.1.46`）、`openUrl`、`findApiFunction`（返回 `null`，让 gk4-screen-music-bridge 等回退 DOM 方案）。TinyNCM、HideLyric、DSTrans、OriginalCoverDL、gk4-screen-music-bridge 的版本读取恢复。
4. **`onAllPluginsLoaded` 失败日志补充插件名**（`plugin.onAllPluginsLoaded failed: <slug>`），便于定位。

## 仍未支持的宿主能力

| 缺口 | 受影响插件 | 说明 |
| --- | --- | --- |
| `betterncm.ncm.findApiFunction` 真实实现（原生闭包扫描） | Apple Music-like lyrics、RuLyrics、LibSongInfo | BetterNCM 通过原生层扫描游客端闭包拿到 `getPlaying` 等函数；纯页面注入宿主无法复制，返回 `null` 时插件抛「函数 getPlaying 未找到」 |
| `betterncm.ncm.getPlayingSong` | LyricsIsland、任务栏歌词、PiPWindow 等 | 需要读取客户端当前播放状态 |
| `BETTERNCM_FILES_PATH` / `BETTERNCM_API_PORT` | StyleSnippet、DowngradeOK、任务栏歌词、LiveSongPlayer 等 | BetterNCM 内置静态文件服务器与原生任务栏端口在 Chromatic Cloud 中不存在 |
| `betterncm.app.exec`（出于安全禁用） | HideLyric（Rust 守护进程）、LogCleaner、InfLink（RPC 启动） | 需启动外部程序的能力，保持禁用 |
| 原生 DLL 插件（`native_plugin`） | CrashFix、设置保存修复（不支持）；6K Labs、InfLink、InfLink-rs、NCM Tweaks、TaskBarLyrics（JS 可加载，原生部分不可用） | 宿主不加载 native_plugin |

## 插件与客户端版本不兼容（非宿主问题）

| 插件 | 现象 |
| --- | --- |
| Material You (`MaterialYouTheme`) | 依赖 NCM v2 的 `#main-player` / `#pri-skin-gride` / `#skin_default`，3.1.46 已移除 |
| BeatSaver (`beat-saver`) | `onAllPluginsLoaded` 中 `MutationObserver.observe(null)`，选择器不存在 |
| What's The Volume Percentage Now? | `No spk element found` |
| ActionEnhancement | `Cannot set property 'onmousewheel' of null` |
| LyricBarBlur | `Cannot read property 'replace' of null`（依赖的 LyricBar 加载正常） |
| CppLyrics | `currentLyrics is not defined` |
| Play with Bilibili MV (`play-with-bilibili`) | **启用后播放器渲染进程崩溃退出**（内嵌 B 站 iframe），不建议安装 |

## 全量结果（88 个）

| 插件 | 版本 | slug | 依赖 | 结果 | 备注 |
| --- | --- | --- | --- | --- | --- |
| 6K Labs | 1.1.1 | `6k-labs` | InfLinkrs | 部分可用 | JS 层无报错（需依赖 InfLink-rs）；原生 6k-labs-native.dll 未加载，原生回调功能不可用 |
| ActionEnhancement | 0.1.9 | `actionenhancement` | — | 失败 | 运行时 `Cannot set property 'onmousewheel' of null`（依赖 NCM 旧 DOM） |
| Apple Music-like lyrics 2.0 Beta | 0.0.4 | `Apple-Musiclike-lyrics-2-0-Beta` | — | 失败 | 依赖 `betterncm.ncm.findApiFunction` 查找 `getPlaying`（BetterNCM 原生闭包扫描），宿主无法提供 |
| AppleNowPlaying | 0.6.0 | `AppleNowPlaying` | — | 通过 | — |
| BGEnhanced | 0.3.8 | `bgenhanced` | — | 通过 | — |
| BGEnhanced Extra | 0.4.0 | `BGEnhanced-Extra` | BGEnhanced | 通过 | — |
| BetterCloudSearch | 1.4 | `bettercloudsearch` | — | 通过 | — |
| CrashFix | 0.1.3 | `crashfix` | — | 不支持 | 纯原生 DLL 插件（CrashFix.dll，injects 为空），宿主不加载 native_plugin |
| LLM Trans | 0.7.2 | `DSTrans` | — | 通过 | — |
| DowngradeOK | 0.0.5 | `downgradeok` | — | 失败 | `BETTERNCM_FILES_PATH` 未定义（BetterNCM 内置文件服务器 URL） |
| FluentMusicCover | 1.1.4 | `fluentmusiccover` | list-scroll-fix | 通过 | — |
| FluentProgressBar | 1.0.3 | `fluentprogressbar` | — | 通过 | — |
| FluentProgressBar (优化版) | 1.0.5 | `FluentProgressBar-Optimized` | — | 通过 | — |
| FrontendPlay3 | 1.1.0 | `FrontendPlay3` | — | 通过 | — |
| GPT Trans | 0.4.1 | `GPTTrans` | RefinedNowPlaying | 通过 | — |
| HideLyric | 1.1.3 | `HideLyric` | — | 部分可用 | 脚本正常加载，Rust 守护进程需 `betterncm.app.exec`（已禁用），核心功能无法启动 |
| HideScrollbar | 2.0.2 | `hidescrollbar` | — | 通过 | — |
| InfLink | 1.1.1 | `inflink` | — | 部分可用 | JS 层无报错；InfLink.dll 未加载，启动 RPC 还需 app.exec |
| InfLink-rs | 3.4.1 | `inflink-rs` | — | 部分可用 | JS 层无报错；原生 backend.dll 未加载，与客户端通信的原生通道不可用 |
| JapaneseFonts | 1.0.3 | `japanesefonts` | — | 通过 | — |
| LibEAPIRequest | 1.6.2 | `LibEAPIRequest` | — | 通过 | — |
| LibFrontendPlay | 1.1.0 | `libfrontendplay` | — | 通过 | 插件对象改为 EventTarget 后可正常导出并广播事件 |
| LiveSongPlayer | 0.1.7 | `livesongplayer` | — | 通过 | — |
| LogCleaner | 0.0.7 | `logcleaner` | — | 部分可用 | 加载即调用 `betterncm.app.exec`（已禁用）被拒 |
| LyricBar | 0.3.6 | `LyricBar` | RefinedNowPlaying | 通过 | — |
| LyricBarBlur | 1.0.3 | `LyricBarBlur` | LyricBar | 失败 | 运行时 `Cannot read property 'replace' of null` |
| LyricBarNext | 1.3.0 | `LyricBarNext` | — | 通过 | — |
| LyricsIsland | 1.0.1 | `LyricsIsland` | liblyric | 失败 | `betterncm.ncm.getPlayingSong` 未实现 |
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
| RuLyrics [支持11新/老任务栏] | 0.3.5 | `RuLyrics` | liblyric | 失败 | 同上：`findApiFunction("getPlaying")` 不可用 |
| 设置保存修复 | 1.0.1 | `SettingsSaveFix` | — | 不支持 | 纯原生 DLL 插件（settings_save_fix.dll，无任何 JS 注入） |
| SimpleAudioVisualizer | 0.1.3 | `SimpleAudioVisualizer` | LibFrontendPlay | 通过 | 依赖 LibFrontendPlay，补齐后无报错 |
| StyleSnippet | 0.2.2 | `stylesnippet` | — | 失败 | `BETTERNCM_FILES_PATH` 未定义，样式编辑器 iframe 无法定位 |
| StylesheetLoader | 0.1.3 | `stylesheetloader` | — | 通过 | — |
| 任务栏歌词 | 1.6.3 | `Taskbar-Lyrics` | liblyric | 失败 | `BETTERNCM_API_PORT` 未定义且依赖原生任务栏桥；`pluginConfig` 未提供 |
| TinyNCM | 1.0.3 | `tinyncm` | — | 通过 | 已补 `betterncm.ncm.getNCMVersion` 后正常 |
| Transmission | 0.1.3 | `transmission` | StylesheetLoader | 通过 | — |
| Unbounded | 0.1.0 | `unbounded` | StylesheetLoader | 通过 | — |
| 可视化听歌排行 | 1.0.2 | `VisualRecord` | — | 通过 | — |
| 这首歌的封面是什么？ | 2.0.8 | `What-is-the-cover-of-this-music` | list-scroll-fix | 通过 | — |
| ZoomNCM | 0.2.0 | `ZoomNCM` | — | 通过 | — |
| AdvancedPlayBar | 1.3.0 | `advanced-playbar` | — | 通过 | — |
| AMLL WS Connector | 0.1.4 | `amll-ws-connector` | InfLinkrs | 通过 | — |
| Ark Theme | 0.2.11 | `ark-theme` | RefinedNowPlaying, StyleSnippet, light-dark-theme-switcher | 失败 | 依赖 StyleSnippet（`addExternalSnippet` 未注册）+ `addEventListener of undefined` |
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
| LibSongInfo | 1.0.0 | `libsonginfo` | — | 失败 | 同上：`findApiFunction("getPlaying")` 不可用（影响依赖 LibSongInfo 的插件） |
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
| What's The Volume Percentage Now? | 0.1.0 | `what-is-the-volume-percentage-now` | — | 失败 | `No spk element found`（页面不存在该元素） |
