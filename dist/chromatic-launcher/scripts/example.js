// 示例：在 Chromium 页面左上角加一个 "Chromatic Cloud" 悬浮角标
// 放到 %USERPROFILE%\.chromatic\<目标exe名>\scripts\ 下即可热加载
import { chrome } from "chromatic"

chrome.blink.add_blink_parse_html_manipulator(html => {
    if (!html.includes("<body") || !html.includes("</html>")) return html
    if (html.includes("data-chromatic-cloud-badge")) return html

    return html.replace("<body", `
        <div data-chromatic-cloud-badge="1" style="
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
        ">Chromatic Cloud</div>
        <body`)
})
