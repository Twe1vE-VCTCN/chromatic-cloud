// 网易云音乐专用示例：在 CEF 页面左上角加一个 "Chromatic" 悬浮角标
// 由 run.bat 自动同步到 %USERPROFILE%\.chromatic\cloudmusic.exe\scripts\ 并热加载
import { chrome } from "chromatic"

chrome.blink.add_blink_parse_html_manipulator(html => {
    // 只在完整 HTML 文档且尚未注入过时处理，避免分片 HTML 重复插入
    if (!html.includes("<body") || !html.includes("</html>")) return html
    if (html.includes("data-chromatic-badge")) return html

    return html.replace("<body", `
        <div data-chromatic-badge="1" style="
            position: fixed;
            left: 12px;
            top: 10px;
            padding: 6px 14px;
            font: 12px/1.4 'Microsoft YaHei', sans-serif;
            color: #ecfdf5;
            background: rgba(16, 185, 129, 0.22);
            border: 1px solid rgba(16, 185, 129, 0.45);
            border-radius: 999px;
            backdrop-filter: blur(12px);
            z-index: 2147483647;
            pointer-events: none;
        ">Chromatic Cloud · CloudMusic</div>
        <body`)
})
