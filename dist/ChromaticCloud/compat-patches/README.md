# 第三方插件兼容补丁（compat-patches）

首轮 88 插件全量测试（`docs/plugin-test-report.md`）中有 7 个插件在网易云 3.1.46 上初始化失败。逐个分析源码并做真机探针验证后，处置结果如下：

| 插件 | 处置 | 说明 |
| --- | --- | --- |
| Material You | **换用官方 v3 fork** | 插件库收录了 `MaterialYouThemeNCMv3`（long45343 维护，标注 `ncm3-compatible`），真机验证注入正常（13 个样式标签）。从插件市场/仓库下载 `MaterialYouThemeNCMv3` 即可 |
| Ark Theme | **本目录补丁版** | 见下 |
| LyricBarBlur | **本目录补丁版** | 见下 |
| ActionEnhancement | **本目录补丁版** | 见下；v3 原生已支持音量区滚轮 |
| What's The Volume Percentage Now? | **本目录补丁版** | 见下 |
| BeatSaver | **不修** | 功能完全绑定 NCM v2 歌单 DOM（`.g-mn.one`、`.td.col.title`），v3 上无对应物，防崩后也没有任何功能 |
| CppLyrics | **不修（原生类）** | 桌面歌词窗口由 5.6MB 的 `bncm-plugin.dll` 渲染，JS 只是喂数据；Chromatic Cloud 不加载第三方原生 DLL（与 TaskBarLyrics 同类限制） |

## 补丁版说明

每个补丁版都有目录（可读源码）与同名 `.plugin`（可直接放入 Chromatic Cloud 的 `packages/`）。

### ArkTheme（0.2.11）

- **原版失败原因**：通过 `plugins.StyleSnippet.addExternalSnippet` 注册样式——该 API 在 StyleSnippet 的 React 编辑器组件渲染时才赋值，本宿主的 cc-core 设置面板不渲染它，永远拿不到；另 `.rnp-checkbox`（RefinedNowPlaying 设置项）不存在导致 `addEventListener of undefined` 每秒抛错。
- **补丁方案**：StyleSnippet 包内自带完整 Less 4.1.3 编译器并挂到 `window.less`。补丁版直接 `window.less.render(theme.less)`（真机实测 17.8KB → 688KB CSS）注入 `<style id="ark-theme-css">`，不再依赖 StyleSnippet 的编辑器 API。上游的"优化底栏"开关（RNP 设置联动）随 RNP 设置 UI 一并移除。
- **依赖**：`StyleSnippet`（提供编译器）。

### LyricBarBlur（1.0.3）

- **原版失败原因**：`localStorage.getItem("refined-now-playing-font-family").replace(...)` —— RefinedNowPlaying 未写入该 key 时返回 null（真机确认该 key 为 null）。
- **补丁方案**：一行兜底 `(... || "")`，其余代码不变。
- **依赖**：`LyricBar`（`.lyric-bar` 由它渲染；本补丁只消除崩溃，歌词栏实际显示取决于 LyricBar 在 v3 的渲染）。

### ActionEnhancement（0.1.9）

- **原版失败原因**：对 `.j-vol, .cmd-icon-volume`（v2 音量元素，v3 已不存在）`querySelector(...).onmousewheel` 直接赋值 null 报错。
- **真机发现**：**NCM 3.1.46 原生已支持在音量控件上滚轮调音量**（无补丁时合成滚轮事件即驱动 `VolumnSlider_*` 滑块 1→0.97→1），原版核心功能无需移植，补丁版若保留滚轮反而会双重调节。
- **补丁方案**：只保留右键分享按钮"复制当前歌曲 ID"（加 null 防护，best effort）。

### What's The Volume Percentage Now?（0.1.0）

- **原版失败原因**：等待 `.m-player` / `.m-player-fm`（v2 播放条）10 秒超时，`No spk element found`。
- **补丁方案**：hover 音量图标（`.cmd-icon-Volume3`）时把图标替换为百分比文本，数值从 v3 音量弹层 `VolumnSlider_* input[type=range]` 的 `aria-valuetext` 实时读取。注：v3 原生 tooltip（`tooltipNumCss_*`）本身也会显示小号百分比，本补丁是图标原位大字显示。

## 安装方式

把想要的 `.plugin` 放入 Chromatic Cloud 数据目录的 `packages/`（依赖包同样从 BetterNCM 插件库获取），重启客户端。
