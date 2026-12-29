@echo off
chcp 65001 >nul
set "SCRIPTS=%USERPROFILE%\.chromatic\cloudmusic.exe\scripts"
if not exist "%SCRIPTS%" mkdir "%SCRIPTS%"
copy /Y "%~dp0scripts\*.js" "%SCRIPTS%\" >nul 2>&1
if exist "%~dp0symbols.json" copy /Y "%~dp0symbols.json" "%USERPROFILE%\.chromatic\cloudmusic.exe\symbols.json" >nul 2>&1
"%~dp0chromatic-loader.exe" --exe "H:\Program Files\NetEase\CloudMusic\cloudmusic.exe"
pause
