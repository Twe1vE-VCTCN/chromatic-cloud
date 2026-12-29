// 示例：给 Chromium 页面左上角加一个 "Chromatic" 悬浮角标
// 放到 %USERPROFILE%\.chromatic\<目标exe名>\scripts\ 下即可热加载
import { chrome } from "chromatic"

chrome.blink.add_blink_parse_html_manipulator(html => {
    if (html.includes('<body')) {
        return html.replace("<body", `
           <div style="
          position: fixed;
          left: 13px;
          top: 11px;
          background: #00000022;
          color: white;
          z-index: 9999;
          backdrop-filter: blur(20px);
          padding: 10px 20px;
          font-size: 15px;
          border-radius: 100px;
          overflow: hidden;
          border: 1px solid #00000038;
          font-family: Consolas;
          cursor: pointer;
      " onclick="location.reload()">Chromatic</div>
      <body
            `)
    }
    return html
})
