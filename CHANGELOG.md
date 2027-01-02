# 更新日志

所有 notable 变更记录于此。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)；
下载请到 [Releases](https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases)。

> Chromatic Cloud 仍在开发中，以下均为预发布版本。

## [0.5.2] - 2027-01-03

### 修复
- 面板「插件源」里的链接点击后现在会用系统默认浏览器打开：宿主新增 `/api/app/open_url` 端点（`ShellExecuteW`，仅允许 http/https），`betterncm.app.openUrl` 与 cc-core 插件源链接都改为走该端点（此前 `window.open` 在内嵌 CEF 72 页面中无效）

## [0.5.1] - 2027-01-01

### 修复
- 勾选首次使用设置后，任务栏、Alt-Tab、标题栏与系统托盘图标现统一替换为 Chromatic Cloud 图标：
  - 注入宿主进程后立即为本进程顶层窗口设置大/小窗口图标与窗口类图标，并持续巡检后续新建/重设图标的窗口（`icon_patch` hook）
  - 内联挂钩 `shell32!Shell_NotifyIconW`，把托盘图标替换为 Chromatic Cloud 图标
- 经启动器冷启动时任务栏与托盘图标均会替换；使用 `--attach` 接管已运行实例时窗口图标立即替换，托盘图标需等应用下次更新托盘图标时刷新

## [0.5.0] - 2027-01-01

### 变更
- 全部产物与仓库文件统一为 Chromatic Cloud 命名：`ChromaticCloud.dll`、`Chromatic Cloud.exe`、`ChromaticCloudLoader.exe`、`dist/ChromaticCloud/`、`installer/ChromaticCloud.iss`，xmake 目标与 CI 工作流同步更名

### 新增
- 绿色版双击 `Chromatic Cloud.exe` 即用：不弹注入器窗口，后台静默扫描网易云音乐路径并注入；启动器自动把内置 `scripts/plugins/packages/compat-patches/symbols.json` 增量同步到数据目录
- 首次使用弹出一次「首次使用 · 快速设置」（默认全部勾选，写入 `first_run=1`，`--firstrun` 可重开）：
  - 创建桌面快捷方式（Chromatic Cloud）
  - 添加到开始菜单（Chromatic Cloud）
  - 把网易云音乐快捷方式换成 Chromatic Cloud 图标并改由本程序启动
  - 将 Chromatic Cloud 固定到任务栏（Windows 11 限制了自动固定，失败时会提示手动右键固定）
  - 删除网易云音乐的桌面与开始菜单快捷方式

### 变更（安装版）
- 默认创建桌面快捷方式与开始菜单项，双击即可使用；卸载时一并清理

## [0.4.4] - 2026-12-27

- 发布与构建：合并冲突的两套 Release 工作流，推送 `main` 即触发 CI；`build_loader.bat` 改用 vswhere 自动定位 MSVC/SDK；`rebuild.ps1` 改为项目一键重建与二进制同步
- 宿主兼容：补齐 CEF 72 的 `structuredClone`（含循环引用）/ `Object.hasOwn` / `Array.prototype.at` 与 `onConfig` 的 `makeSelect` / `makeCheckbox` / `makeText`；一键模式支持 `config.ini` 的 `args=`
- 兼容补丁随包分发：ArkTheme / LyricBarBlur / ActionEnhancement / Whats-The-Volume-Percentage-Now 四个网易云 3.1.46 补丁 `.plugin`
- 面板与壁纸：拖拽改用 Pointer Events；Wallpaper Engine 扫描改用 `project.json` stamp 增量复用缓存，缓存上限提升至 2000

## [0.4.3] - 2026-12-27

> 0.4.0–0.4.2 为内部迭代版本号，未单独发布，变更直接进入 v0.4.3。

- BetterNCM 兼容：评估 88 个社区插件（18 个实测运行）；运行全套插件测试套件，补齐宿主运行时缺口，修复或给出结论共 7 个失败插件
- 启动器：一键自动注入启动器成为默认发布形态
- cc-skin：Wallpaper Engine 创意工坊壁纸扫描、黑白玻璃模式、黑胶页即时背景、隐藏主页控件等
- 面板：共享设计系统重做启动器/插件面板/设置；设置面板可缩放；面板改为可调 Windows 风格窗口（替代 CSS zoom）
- 随包分发 `DESIGN.md`

## [0.3.0] - 2026-12-27

- cc-skin 插件：自定义图片/视频壁纸、亚克力磨砂播放条、黑胶歌词页壁纸
- cc-core 视觉：圆形云朵角标、磨砂侧栏/搜索框透明度可调、云 logo 居中最大化
- fs 桥接：新增 `betterncm.fs` 兼容桥（本地 HTTP）；插件改走本地 HTTP 加载，修复大段内联 HTML 导致的 IPC 崩溃
- 打包：新增便携版 zip 与 Inno Setup 安装程序

## [0.2.0] - 2026-12-27

- 插件系统：兼容 BetterNCM 1.3.4 插件协议（`manifest.json` / `injects.Main` / `plugin` 生命周期 / `.plugin` ZIP 自动解压 / 插件源列表）
- 内置插件：`cc-core`（角标与插件管理面板）、`ui-cleaner`、`theme-tweak`、`hello-cloud.plugin`

## [0.1.0] - 2026-12-26

- 首个预发布版本：适配网易云音乐 PC 客户端（CEF 72 / Chromium 72）
- 修复首屏 HTML 改写 hook 时机，预置 `symbols.json` 实现首次运行即热启动
- 中文图形界面启动器、圆角云朵图标与示例角标脚本

[0.5.2]: https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases/tag/v0.5.2
[0.5.1]: https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases/tag/v0.5.1
[0.5.0]: https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases/tag/v0.5.0
[0.4.4]: https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases/tag/v0.4.4
[0.4.3]: https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases/tag/v0.4.3
[0.3.0]: https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases/tag/v0.3.0
[0.2.0]: https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases/tag/v0.2.0
[0.1.0]: https://github.com/Twe1vE-VCTCN/chromatic-cloud/releases/tag/v0.1.0
