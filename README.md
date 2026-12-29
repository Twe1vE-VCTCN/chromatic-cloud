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

### 网易云音乐专用包（开箱即用）

目录：`dist/chromatic-cloudmusic/`

| 文件 | 说明 |
| --- | --- |
| `run.bat` | **推荐**。启动中文 GUI 启动器，点击「启动并注入」即可 |
| `run-console.bat` | 控制台启动器，便于查看注入与脚本日志；目标路径在批处理内的 `--exe` 参数中指定 |
| `chromatic.dll` | 注入内核（CEF 72 适配版） |
| `chromatic-launcher.exe` / `chromatic-loader.exe` | GUI / 控制台加载器 |
| `config.ini` | GUI 启动器读写的目标路径与加载参数，默认指向本机网易云音乐客户端 |
| `symbols.json` | 预置符号缓存，保证首次运行即热启动 |
| `scripts/example.js` | 示例改造脚本（左上角悬浮角标） |

使用步骤：

1. 双击 `run.bat` 打开中文 GUI 启动器。
2. 在「目标程序」一栏确认或点击「浏览…」选择网易云音乐的 `cloudmusic.exe`，路径会自动保存到包内 `config.ini` 的 `target=` 项；也可以直接编辑 `config.ini`。
3. 点击「启动并注入」，按提示允许管理员权限。网易云音乐主界面左上角出现「Chromatic Cloud · CloudMusic」角标即表示注入成功。
4. 每次启动时，批处理都会把包内的 `.js` 脚本与 `symbols.json` 同步到用户目录，因此只需修改包内 `scripts` 目录中的脚本即可生效。同步目标目录为：

```text
%USERPROFILE%\.chromatic\cloudmusic.exe\
```

> 若改用 `run-console.bat`，注意它的目标路径写死在批处理最后一行的 `--exe` 参数里，不读取 `config.ini`；安装路径不同时请直接修改该行。

自定义脚本示例（见 `scripts/example.js`）：

```javascript
import { chrome } from "chromatic"

chrome.blink.add_blink_parse_html_manipulator(html => {
    if (!html.includes("<body") || !html.includes("</html>")) return html
    if (html.includes("data-my-mod")) return html
    return html.replace("<body", `<div data-my-mod="1">Hello Chromatic</div><body`)
})
```

> 提示：处理 HTML 分片时请同时判断 `<body` 与 `</html>`，并用自定义属性去重，避免重复插入。

### 从源码构建

依赖 xmake 与 Visual Studio（clang-cl），执行：

```bash
xmake config --toolchain=clang-cl --mode=releasedbg --yes
xmake b chromatic
```

构建产物位于 `build/windows/x64/release/chromatic.dll`。

## CEF 72 Hook 修复

网易云音乐使用 CEF 72，主文档解析入口为 `HTMLDocumentParser::appendBytes`。此前实跑中 hook 虽能精确安装，但回调始终未触发，根因是**安装太慢、错过了首屏解析窗口**：

- 冷启动没有符号缓存时，渲染进程要先通过 IPC 向主进程查询符号（~200 ms），再线性扫描 `libcef.dll` 约 128 MB 的 `.text` 段定位函数（~648 ms），合计约 1.45 秒；
- 网易云音乐首屏 HTML 在这之前已经解析完毕，且 SPA 路由切换不会重新解析主文档。

本次在 `src/hooks/blink_parse_html_manipulator.cc` 做了三项修复：

1. **本地符号缓存直读**：新增 `read_local_symbol()`，直接读取 `%USERPROFILE%\.chromatic\cloudmusic.exe\symbols.json`，以 `.text` 段 CRC32 校验，绕开 IPC 往返；无缓存时扫描完立即落盘。
2. **加速首次扫描**：`fast_find_xref` 先用 16 位 `48 8d` / `4c 8d` 候选过滤再做完整 displacement 比对，扫描耗时 648 ms → 246 ms。
3. **交付包预置 `symbols.json`**：`{"HTMLParser__AppendBytes":[79268080,-481785943]}`，并由 `run.bat` / `run-console.bat` 自动同步。**第一次运行就是热启动**，hook 在 `Installation completed` 后约 100 ms 内命中。

效果验证：HTML 由 12271 字节改写为 12807 字节，`Processed 1 manipulators` 正常触发，左上角角标可见。当网易云音乐升级导致 `libcef.dll` 的 `.text` CRC32 变化时，缓存会自动失效并重新计算偏移。

## 示例效果

交付包内置的 `scripts/example.js` 会在网易云音乐主界面左上角注入一个半透明角标，用于验证 HTML 改写链路已生效：

```javascript
import { chrome } from "chromatic"

chrome.blink.add_blink_parse_html_manipulator(html => {
    if (!html.includes("<body") || !html.includes("</html>")) return html
    if (html.includes("data-chromatic-badge")) return html

    return html.replace("<body", `
        <div data-chromatic-badge="1" style="
            position: fixed; left: 12px; top: 10px;
            padding: 6px 14px; font: 12px/1.4 'Microsoft YaHei', sans-serif;
            color: #ecfdf5; background: rgba(16, 185, 129, 0.22);
            border: 1px solid rgba(16, 185, 129, 0.45);
            border-radius: 999px; backdrop-filter: blur(12px);
            z-index: 2147483647; pointer-events: none;
        ">Chromatic Cloud · CloudMusic</div>
        <body`)
})
```

## 来源与许可 / Attribution & License

- 本项目基于 **[std-microblock/chromatic](https://github.com/std-microblock/chromatic)** 继续开发，原项目 README、核心架构与上游源码的版权归原作者 `std-microblock` 及上游贡献者所有。
- 上游当前 `master` 分支**未附带 LICENSE 文件**（GitHub 仓库 `license` 字段为空）；同一仓库的 `v2` 分支（BetterNCM 代码存档）采用 **GNU General Public License Version 3 (GPL-3.0)**。
- 本项目据此沿用 **GPL-3.0** 发布，完整许可文本见根目录 [LICENSE](LICENSE)（逐字沿用上游 `v2` 分支的 GPL-3.0 原文）。本分支新增的 CEF 72 hook 修复、网易云音乐专用包与相关文档同样按 GPL-3.0 提供。
- 按 GPL-3.0 第 5 条要求：本项目更名为 Chromatic Cloud 以显著区别于上游，保留了上游来源声明；软件按「现状」提供，不附带任何明示或默示担保。
- `deps/` 下的第三方依赖（blook、cpp-ipc、Zydis 等）各自遵循其原有许可证。若上游后续补充或变更许可条款，相关上游代码的许可以其正式声明为准。
