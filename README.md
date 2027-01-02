<div align=center>
<img src="assets/icon.png" width="200" alt="Chromatic Cloud"/>
<h1>Chromatic Cloud</h1>
<h5>Chromium/V8 modifier for NetEase Cloud Music | 网易云音乐定制版 Chromium/V8 修改器</h5>  
</div>

> [!WARNING]
> **Chromatic Cloud 仍在开发中**：功能、脚本接口与配置方式可能调整，遇到问题欢迎提交 Issue。

## 项目说明

**Chromatic Cloud**（仓库 `chromatic-cloud`）基于 [std-microblock/chromatic](https://github.com/std-microblock/chromatic) 继续开发，重点适配 **网易云音乐 PC 客户端（CEF 72 / Chromium 72）**，提供开箱即用的注入包并修复了首屏 HTML 改写 hook 的时机问题。详见下方「CEF 72 Hook 修复」与「网易云音乐专用包」。

## 文档/使用方法

### 下载安装

到 [Releases](https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases) 下载当前版本：

| 发行形式 | 文件 | 说明 |
| --- | --- | --- |
| 安装版 | `ChromaticCloud-v0.5.2-Setup.exe` | 安装到当前用户目录（无需管理员权限），自动创建桌面与开始菜单快捷方式（名称均为 `Chromatic Cloud`），双击即可使用，并附带卸载程序 |
| 便携版 | `ChromaticCloud-v0.5.2-Portable.zip` | 解压到任意目录，双击 `Chromatic Cloud\Chromatic Cloud.exe`（或 `run.bat`）即可，无需安装 |

### 网易云音乐专用包（开箱即用）

目录：`dist/ChromaticCloud/`

| 文件 | 说明 |
| --- | --- |
| `run.bat` | 等价于双击 `Chromatic Cloud.exe`：自动同步内置资源、静默定位网易云音乐并后台注入 |
| `run-console.bat` | 控制台启动器，便于查看注入与脚本日志；目标路径在批处理内的 `--exe` 参数中指定 |
| `ChromaticCloud.dll` | 注入内核（CEF 72 适配版） |
| `Chromatic Cloud.exe` | **绿色版主程序**（双击即用，不弹注入器窗口，静默扫描网易云音乐路径并后台注入；首次使用弹出一次「快速设置」；`--gui` 打开完整设置界面，`--firstrun` 重新触发首次设置，`--help` 查看说明） |
| `ChromaticCloudLoader.exe` | 控制台注入器，保留给需要精确控制的高级用户（`--exe` / `--attach` / `--dll` 等） |
| `config.ini` | 目标路径与加载参数；`target=` 留空时一键模式自动探测（运行实例 → 注册表 → 常见路径），找不到会弹窗让你选一次并永久记住；`first_run=1` 记录已完成首次设置 |
| `symbols.json` | 预置符号缓存，保证首次运行即热启动 |
| `scripts/00_plugin_host.js` | BetterNCM 兼容插件宿主（扫描插件并生成静态资源，主文档仅注入一个外部 loader 标签） |
| `scripts/example.js` | 宿主脚本示例（默认注释禁用） |
| `plugins/` | 内置插件（`cc-core`、`cc-skin`、`ui-cleaner`、`theme-tweak`），manifest 格式兼容 BetterNCM |
| `packages/` | 放置 BetterNCM `.plugin` ZIP 包，启动时自动解压到 `plugins_runtime/` |
| `compat-patches/` | 随包附带的 4 个网易云 3.1.46 兼容补丁 `.plugin` 与说明（`Chromatic Cloud.exe` 启动时与安装程序会同步到数据目录） |

使用步骤：

1. 双击 `Chromatic Cloud.exe`（或 `run.bat`、桌面/开始菜单的 `Chromatic Cloud` 快捷方式）：程序不弹出注入器窗口，在后台静默扫描网易云音乐路径（上次记住的路径 → 正在运行的实例 → 注册表 → 常见安装路径）并注入，网易云音乐关闭后启动器自动退出。
2. **首次使用**会弹出一次「首次使用 · 快速设置」，以下 5 项默认全部勾选，点「确定」一次应用，点「跳过」不做任何系统改动；设置完成后写入 `config.ini` 的 `first_run=1`，之后不再询问（需要重开时运行 `Chromatic Cloud.exe --firstrun`）：
   - 创建桌面快捷方式（`Chromatic Cloud`）
   - 添加到开始菜单（`Chromatic Cloud`）
   - 把网易云音乐快捷方式换成 Chromatic Cloud 图标并改由本程序启动（改写桌面上指向 `cloudmusic.exe` 的网易云快捷方式，使其指向 `Chromatic Cloud.exe`，图标随之替换；同时勾选第 5 项时直接删除这些旧快捷方式）
   - 将 Chromatic Cloud 固定到任务栏（受 Windows 11 限制，见下方说明）
   - 删除网易云音乐的桌面与开始菜单快捷方式（仅删除名为网易云音乐/NetEase Cloud Music 或指向 `cloudmusic.exe` 的快捷方式，不触碰 `Chromatic Cloud` 自身）
3. 只有在所有自动探测都失败时才会弹出提示框，选择一次 `cloudmusic.exe` 后永久记住，之后仍旧一键直达。
4. 高级用法：`Chromatic Cloud.exe --gui` 打开完整设置界面（手动选择目标、启动参数、附加进程）；同目录的 `ChromaticCloudLoader.exe` 控制台注入器支持 `--exe / --attach / --dll` 等参数。
5. 注入成功的标志：网易云音乐左上角的原生 logo 被圆形 Chromatic Cloud 图标替换；点击该圆形图标可打开插件管理面板。同时，注入内核会把运行中进程的任务栏按钮图标、窗口/Alt-Tab 图标与系统托盘图标一并替换为 Chromatic Cloud 图标。一键模式的运行日志写在启动器目录的 `Chromatic Cloud.log`。
6. 每次启动时，程序都会把包内的 `scripts\*.js`、`plugins\`、`packages\`、`compat-patches\` 与 `symbols.json` 增量同步到用户目录（大小与修改时间未变化则跳过），因此只需修改包内对应目录即可生效。同步目标目录为：

> **关于固定到任务栏**：Windows 11（含 25H2/26H2）未公开允许普通程序自动固定任务栏的接口，系统会静默忽略脚本化的固定请求。首次设置勾选「固定到任务栏」时，程序会校验任务栏固定目录是否出现 `Chromatic Cloud`，失败时弹出提示并在日志中记录，此时请在开始菜单右键 `Chromatic Cloud` 选择「固定到任务栏」即可。

```text
%USERPROFILE%\.chromatic\cloudmusic.exe\
```

> 若改用 `run-console.bat`，它会读取 `config.ini` 的 `target=`（与 GUI 启动器共用配置），目标路径不同时可在 GUI 中重新选择并保存，或直接编辑 `config.ini`。

自定义脚本示例（见 `scripts/example.js`）：

```javascript
import { chrome } from "chromatic"

chrome.blink.add_blink_parse_html_manipulator(html => {
    if (!html.includes("<body") || !html.includes("</html>")) return html
    if (html.includes("data-my-mod")) return html
    return html.replace("<body", `<div data-my-mod="1">Hello Chromatic Cloud</div><body`)
})
```

> 提示：处理 HTML 分片时请同时判断 `<body` 与 `</html>`，并用自定义属性去重，避免重复插入。`import { chrome, fs, infra } from "chromatic"` 中的 `fs` 提供 `data_dir()`、`read_text()`、`write_text()`、`list()`、`is_dir()`、`file_size()`、`create_dir()`、`remove()`、`extract_zip()` 等宿主侧文件能力。

### 界面设计

启动器窗口、插件管理面板与各插件设置界面共用同一套设计系统，完整 token 与规则见根目录 [DESIGN.md](DESIGN.md)。

| 位置 | 做法 |
| --- | --- |
| 启动器（`launcher/ChromaticCloud.c`） | Win32 GDI 自绘：近黑底、发丝线分组、唯一珍珠色主按钮、状态点（就绪 / 监视中 / 已停止）、Segoe UI Variable + Cascadia Mono；按钮与复选框全部 `BS_OWNERDRAW`，按 `GetDpiForWindow` 全量 DPI 缩放，深色标题栏，支持 Tab 键切换焦点 |
| 插件管理面板（`cc-core`） | 默认 420 × 560 的圆角毛玻璃窗口式面板，可像 Windows 窗口一样拖动标题栏移动、拖动四边/四角自由拉伸尺寸（内容按容器宽度重新排版、字号不变，壁纸画廊自动增加列数）、双击标题栏或点最大化按钮铺满客户端、点尺寸读数恢复默认尺寸，位置与尺寸本地持久化；分段式标签、扁平行列表（每行一盏取自 logo 的状态灯，颜色按插件 slug 固定分配）、ghost / quiet / danger 三档按钮、自绘滑块与复选框、键盘焦点环 |
| 插件设置界面（`cc-skin` / `theme-tweak` / `ui-cleaner`） | 复用 cc-core 的 `.cc-skin-*` 组件与同一套 token；`cc-skin` 按「背景 / Wallpaper Engine / 播放栏 / 侧栏与搜索框 / 歌词页」分组，`theme-tweak` 改为 6 个色板按钮 + 侧栏毛玻璃滑块 |

约定：颜色只表示状态与身份，不做装饰；不使用卡片嵌套、蓝紫渐变与 emoji 图标。

### 插件系统（兼容 BetterNCM 1.3.4）

参考 [BetterNCM v2 存档](https://github.com/std-microblock/chromatic/tree/v2) 与 [1.3.4 Release](https://github.com/std-microblock/chromatic/releases/tag/1.3.4)，本分支实现了 BetterNCM 风格的插件加载、生命周期与插件源列表：

- **插件目录**（位于 `%USERPROFILE%\.chromatic\cloudmusic.exe\`）：
  - `plugins\`：由启动器从交付包同步的内置插件；
  - `plugins_dev\`：开发用插件目录，不会被同步覆盖；
  - `packages\`：放入 BetterNCM `.plugin` ZIP 包，启动时通过 Windows 自带 `tar.exe` 解压到 `plugins_runtime\`（按文件大小 stamp 缓存，未变化不重复解压）；
  - `disabled.json`：JSON 字符串数组，列出要禁用的插件 `slug` 或 `name`。
- **manifest.json 示例**：

```json
{
  "manifest_version": 1,
  "name": "My Plugin",
  "slug": "my-plugin",
  "version": "0.1.0",
  "betterncm_version": ">=1.3.4",
  "author": "Your Name",
  "description": "插件说明",
  "injects": {
    "Main": [
      { "file": "style.css" },
      { "file": "main.js" }
    ]
  }
}
```

- **页面内 API**：`betterncm`（`version`、`plugins`、`sources`、`app`、`fs`、`utils`、`ncm`）、`betterncm_native`（同步 `fs` / `app`）、`betterncmFetch`、`loadedPlugins`、页面全局 `dom` 与 React JSX 桥 `h` / `f`（`window.h = React.createElement`、`window.f = React.Fragment`，待网易云暴露 React 后挂载）、每个插件作用域内的 `plugin.onLoad(fn)`、`plugin.onConfig(fn)`、`plugin.onAllPluginsLoaded(fn)`、`plugin.onUnload(fn)`，以及 `plugin.pluginPath`（插件目录绝对路径）与同步的 `plugin.getConfig(key, defaultValue)` / `plugin.setConfig(key, value)`（按插件存于 `<数据目录>\plugin_config\<slug>.json`）。回调约定与 BetterNCM 1.3.4 一致：`onLoad` / `onAllPluginsLoaded` 的 `this` 指向插件对象，`onLoad(fn)` 额外把插件对象作为第一个参数传入（可用 `this.mainPlugin` / 参数 `p.mainPlugin` 导出接口），`onAllPluginsLoaded(fn)` 传入已加载插件表（同时按 slug 与插件名索引，如 `plugins.StylesheetLoader`），插件模块顶层 `this` 也是插件对象（`StylesheetLoader` 依赖 `this.loadStylesheet = ...`）；`onConfig(tools)` 既支持旧约定 `({ container })`，也提供 `tools.makeBtn(text, onClick, primary)` / `tools.makeInput(value, options)` 供 BetterNCM 1.x 设置页使用；`betterncm.app.getSucceededHijacks()` 返回 `[]`（宿主不修改网易云原生模板，不会抛错）；`betterncm.ncm` 提供 `getNCMVersion()` / `getNCMFullVersion()` / `getNCMPackageVersion()` / `getNCMBuild()`（解析 UA `NeteaseMusicDesktop/3.1.46.205697`）、`openUrl(url)`、`getPlayingSong()` / `getPlaying()`（歌曲 id / 名称 / 歌手 / 专辑 / 时长，来自 channel 事件 + 页面 API 请求捕获 + 播放条文本搜索解析）与 `findApiFunction("getPlaying")`（返回 `[fn, ctx]` 元组，其余名字返回 `null`）；同时提供 BetterNCM 全局 `BETTERNCM_API_PORT` / `BETTERNCM_FILES_PATH`（数据目录静态挂载 URL）、`legacyNativeCmder` 兼容层（映射到 `channel.registerCall`）与 `betterncm.app.exec(cmd)`（分离式隐藏窗口执行，返回 PID）；插件对象是 `EventTarget`（`this.mainPlugin.addEventListener` / `dispatchEvent` 可用，LibFrontendPlay 等事件型插件依赖）；manifest 的 `hide: true` 只影响插件列表显示，不再阻止加载（PluginMarket、MoreHooks 依赖）。`onLoad` / `onAllPluginsLoaded` 会等网易云 React 外壳、底部播放栏、`APP_CONF` 与 React 桥就绪后再触发（9 秒超时兜底），避免插件在依赖全局尚未定义时初始化。文件系统调用由主进程 `src/http/fs_server.cc` 提供的本地 HTTP 桥（`127.0.0.1` 随机端口 + `api.json` 发现）承载，支持 `read_file` Range 与 CORS，可为本地图片/视频生成 `mountFile` URL。
- **插件加载方式**：宿主把 runtime、loader 与包装后的插件 CSS/JS 写入 `plugins_runtime/`，由本地 HTTP 桥注册静态挂载（`api.json` 中的 `static` 字段）；`BlinkParseHTMLManipulator` 只回传 `<script src=".../__cc_loader.js">` 一个标签，并在主文档 CSP 的 `script-src` 中放行当前 HTTP origin（网易云默认白名单不含 `127.0.0.1` 随机端口）。外部 loader 依次加载 `__cc_host.json`、runtime 与各插件资源，全部执行完毕后调用 `window.__ccRuntimeStart()` 触发 `onLoad` / `onAllPluginsLoaded`。这样避免大段内联 HTML 经 IPC 回传导致主进程 `__fastfail`（`0xC0000409`），同时保留每个插件独立的 `plugin` 作用域。
- **内置插件**：
  - `cc-core`：圆形 Chromatic Cloud 图标（使用项目 logo 资源 `plugins/cc-core/logo.png`：从 `assets/icon.png` 裁出云朵主体、去白底并居中放大到圆内最大，经 `fs.mountFile` 挂载，按 `.cmd-icon-logo` 真实位置对齐并覆盖原生红色 logo），同时将 `#topArea .cmd-icon-title` 内的「网易云音乐」SVG 字标通过 CSS 伪元素替换为 `Chromatic Cloud` 文字；含插件管理面板（已安装插件、设置入口、本次会话停用、BetterNCM 1.3.4 插件源列表）；
  - `cc-skin`：自定义换肤，使用本地图片或视频作为主内容区背景，可调节模糊、暗化、不透明度、填充方式与视频静音循环；播放栏采用悬浮圆角亚克力毛玻璃（参考 mayflyTheme 的半透明磨砂质感，可调模糊度与底色通透度）；左侧导航栏、顶部搜索框、听歌识曲按钮与后退按钮同样采用磨砂玻璃，不透明度由 `navAlpha` 控制（默认 0.42，设置面板提供「侧栏/搜索框不透明度」滑块 10%–95% 实时调节），并关闭侧栏/搜索框图标自带的 `backdrop-filter` 以避免嵌套模糊出现浅色方块；播放详情页（黑胶/歌词页）同样透出壁纸，以 `#VINYL_COVER_ELEMENT_ID` 的磨砂暗角遮罩与歌词文字阴影保证可读性，并独立调节「歌词页模糊 / 歌词页底色」；设置保存在 `betterncm_config.json`，重启自动恢复；支持一键扫描 Wallpaper Engine 创意工坊壁纸：自动探测各磁盘 Steam 库（常见路径 + `steamapps/libraryfolders.vdf` 交叉盘符），逐项解析 `workshop/content/431960` 下的 `project.json` 生成缩略图画廊，点选即设为网易云背景（视频自动静音循环；场景/网页类标记为不支持），「只看可用」一键筛掉不可直接使用的壁纸，自定义安装可粘贴工坊目录后手动扫描，扫描结果本地缓存，下次打开面板即时显示；
  - `ui-cleaner`：隐藏客户端更新提示与推广横幅，不改动付费/版权内容，可在设置中开关；
  - `theme-tweak`：自定义圆形角标/面板强调色与侧栏毛玻璃强度，设置面板提供 6 个色板（天青 / 薄荷 / 丁香 / 琥珀 / 玫瑰 / 珍珠）与「侧栏毛玻璃」滑块，演示 `plugin.onConfig`；
  - `hello-cloud.plugin`（`packages/`）：示例 `.plugin` 包，按 `Ctrl+Alt+C` 显示已加载插件数。
- **插件兼容性**：对 Enlysure 源 88 个 `.plugin` 完成全量实机测试，最终 **70 通过 / 8 部分可用 / 2 失败 / 1 崩溃 / 2 纯原生**，逐项结果见 [docs/plugin-test-report.md](docs/plugin-test-report.md)；静态缺口分析与运行时补齐见 [docs/betterncm-compat.md](docs/betterncm-compat.md)。针对其中 4 个因 NCM v2 DOM 变化而失败的插件，随包附带 [compat-patches](compat-patches/README.md)（ArkTheme、LyricBarBlur、ActionEnhancement、Whats-The-Volume-Percentage-Now）：把所需补丁放进 `packages\` 并移除同 slug 的原版包后重启即可，面板「插件源」标签也提供「打开补丁目录」入口。
- **插件市场源列表**：沿用 1.3.4「换源」后的官方源（腾讯云热更新 `sources.json`、GitHub Packed Plugins 两个地址、GitCode 镜像、BetterNCM API），可在面板「插件源 (1.3.4)」标签查看。

> 说明：插件 JS 运行在网易云音乐 CEF 页面上下文中，可使用标准 DOM API 与上述 `betterncm.fs` 桥，并已对 CEF 72 补齐 `structuredClone` / `Object.hasOwn` / `Array.prototype.at` 与 `onConfig` 的 `makeSelect` / `makeCheckbox` 等工具。原生窗口标题栏不属于网页 DOM，换肤只覆盖网页内容区；视频编码能否解码取决于客户端内置 CEF 编解码器，推荐 WebM (VP9)。
>
> 安全边界：本地 HTTP 桥仅监听 `127.0.0.1` 随机端口且 API 需随机 key，但 `betterncm` 遵循 BetterNCM 高权限模型（任意路径读写、`app.exec` 启动进程），页面内所有插件等同完全信任。请只安装来源可信的 `.plugin`；`app.exec` 调用会记录到 `ChromaticCloud.log` 便于追溯。

### 从源码构建

依赖 xmake 与 Visual Studio（MSVC，含 C++ 桌面开发组件）。`reflect-cpp` 针对 MSVC 14.52 的编译补丁已内置在 `deps/xmake-repo/`，本地与 CI 使用同一工具链：

```bash
xmake config --toolchain=msvc --mode=releasedbg --yes
xmake b
launcher\build_loader.bat                 # vswhere 自动定位 MSVC/SDK，编译一键启动器与控制台注入器
python scripts\package-release.py 0.5.2   # 生成 Portable.zip 与 Setup.exe（需 Inno Setup 6）
```

核心 DLL 位于 `build/windows/x64/releasedbg/ChromaticCloud.dll`；`scripts/rebuild.ps1` 可一键完成编译并同步二进制到 `dist/ChromaticCloud/`。GitHub Actions 中 `Build` 在推送 `main` 时验证编译，`Release` 在创建 Release（或手动 dispatch）时自动编译、打包并上传安装包。

## CEF 72 Hook 修复

网易云音乐使用 CEF 72，主文档解析入口为 `HTMLDocumentParser::appendBytes`。此前实跑中 hook 虽能精确安装，但回调始终未触发，根因是**安装太慢、错过了首屏解析窗口**：

- 冷启动没有符号缓存时，渲染进程要先通过 IPC 向主进程查询符号（~200 ms），再线性扫描 `libcef.dll` 约 128 MB 的 `.text` 段定位函数（~648 ms），合计约 1.45 秒；
- 网易云音乐首屏 HTML 在这之前已经解析完毕，且 SPA 路由切换不会重新解析主文档。

本次在 `src/hooks/blink_parse_html_manipulator.cc` 做了三项修复：

1. **本地符号缓存直读**：新增 `read_local_symbol()`，直接读取 `%USERPROFILE%\.chromatic\cloudmusic.exe\symbols.json`，以 `.text` 段 CRC32 校验，绕开 IPC 往返；无缓存时扫描完立即落盘。
2. **加速首次扫描**：`fast_find_xref` 先用 16 位 `48 8d` / `4c 8d` 候选过滤再做完整 displacement 比对，扫描耗时 648 ms → 246 ms。
3. **交付包预置 `symbols.json`**：`{"HTMLParser__AppendBytes":[79268080,-481785943]}`，并由启动器自动同步。**第一次运行就是热启动**，hook 在 `Installation completed` 后约 100 ms 内命中。

效果验证：HTML 由 12271 字节改写为 12807 字节，`Processed 1 manipulators` 正常触发，左上角圆形图标可见。当网易云音乐升级导致 `libcef.dll` 的 `.text` CRC32 变化时，缓存会自动失效并重新计算偏移。

## 实测效果

`dist/ChromaticCloud/` 实跑日志显示：`Injected 6 plugins (8 assets) via HTTP loader` 在 hook 安装完成后触发，`Processed 1 manipulators` 正常执行，静态请求全部命中 `__cc_loader.js`、`__cc_host.json`、`__cc_runtime.js` 与 8 个插件资源；界面中圆形 Chromatic Cloud 图标（使用 `plugins/cc-core/logo.png` 云朵 logo，按 `.cmd-icon-logo` 的 28×28 原生 logo 位置对齐并隐藏原 logo，点击可打开插件管理面板）、插件管理面板、设置弹层与 `.plugin` 包加载均已验证可用。`cc-skin` 下 `#page_pc_main_tab` 为 `blur(32px) saturate(1.8)` 的浅色磨砂底（`navAlpha` 默认 0.42），顶部搜索框、后退与听歌识曲按钮同配方一致；侧栏图标计算样式 `backdrop-filter: none`，无嵌套模糊白方块。页面内 `betterncm.fs` 的 `exists`、`mount_file`、`read_dir` 与 `/api/app/datapath` 均返回 200；`cc-skin` 图片背景 `<img data-cc-skin-media>` 解码显示（`naturalWidth=1280`），WebM 视频背景 `<video>` `readyState=4`、`videoWidth=640`、静音循环播放且 Range 请求返回 206；播放栏 `footer.Container_col456s` 计算样式为 `backdrop-filter: blur(32px) saturate(1.8)`、细边框与内高光、圆角 14px 悬浮玻璃条（高对比纹理壁纸下截图确认磨砂通透、按钮完整）；播放详情页（歌词页）`#VINYL_COVER_ELEMENT_ID` 由专辑主色渐变改为 `blur(20px) saturate(1.6)` 半透明暗角遮罩、`.page-footer` 同为 `blur(32px)` 亚克力条，实测黑胶/歌词页背景完整显示壁纸且歌词清晰可读。

界面重做后的实拍验证：启动器窗口（150% DPI）截图确认近黑底、发丝线分组、珍珠主按钮、状态点与等宽日志字体均按 `DESIGN.md` 渲染，无白底控件与文字重叠；客户端内面板计算样式为 `rgba(8, 10, 13, 0.92)` + `backdrop-filter: blur(24px) saturate(1.4)`、圆角 18px、6 个插件行、按钮圆角 10px，行首状态灯按 slug 分配（如 `cc-core` 为丁香 `rgb(195, 184, 240)`），截图目视确认头部、分段标签、扁平行、页脚层次清晰。

## 来源与许可 / Attribution & License

- 本项目基于 **[std-microblock/chromatic](https://github.com/std-microblock/chromatic)** 继续开发，原项目 README、核心架构与上游源码的版权归原作者 `std-microblock` 及上游贡献者所有。
- 上游当前 `master` 分支**未附带 LICENSE 文件**（GitHub 仓库 `license` 字段为空）；同一仓库的 `v2` 分支（BetterNCM 代码存档）采用 **GNU General Public License Version 3 (GPL-3.0)**。
- 本项目据此沿用 **GPL-3.0** 发布，完整许可文本见根目录 [LICENSE](LICENSE)（逐字沿用上游 `v2` 分支的 GPL-3.0 原文）。本分支新增的 CEF 72 hook 修复、网易云音乐专用包与相关文档同样按 GPL-3.0 提供。
- 按 GPL-3.0 第 5 条要求：本项目更名为 Chromatic Cloud 以显著区别于上游，保留了上游来源声明；软件按「现状」提供，不附带任何明示或默示担保。
- `deps/` 下的第三方依赖（blook、cpp-ipc、Zydis 等）各自遵循其原有许可证。若上游后续补充或变更许可条款，相关上游代码的许可以其正式声明为准。
