@echo off
cd /d "%~dp0"
chcp 65001 >nul
chromatic-loader.exe %*
set RC=%ERRORLEVEL%
if not "%RC%"=="0" (
    echo.
    echo [chromatic] 启动器退出码：%RC%
    pause
)
