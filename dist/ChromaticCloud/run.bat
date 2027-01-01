@echo off
chcp 65001 >nul
rem Chromatic Cloud 绿色版入口：程序会自行把脚本/插件同步到数据目录，
rem 静默定位网易云音乐并后台注入；也可直接双击 Chromatic Cloud.exe。
start "" "%~dp0Chromatic Cloud.exe"
