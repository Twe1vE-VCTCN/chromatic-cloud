// Chromatic Cloud 宿主脚本示例（默认不启用）
//
// scripts/*.js 运行在 Chromatic Cloud 的 QuickJS 主进程脚本引擎中，可用于
// 编写比页面插件更底层的逻辑；BetterNCM 风格的功能插件请放在 plugins/ 目录
// 或 packages/*.plugin 中（参见 plugins/cc-core、plugins/ui-cleaner）。
//
// 取消下面注释即可注册一个 HTML 改写器：
//
// import { chrome, fs, infra } from "chromatic"
//
// chrome.blink.add_blink_parse_html_manipulator(html => {
//     if (!html.includes("<body") || !html.includes("</html>")) return html
//     infra.log("data dir:", fs.data_dir())
//     return html.replace("<body", `<div data-cc-sample="1">Demo</div><body`)
// })
