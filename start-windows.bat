@echo off
setlocal EnableExtensions
cd /d "%~dp0"
chcp 65001 >nul
title Augment Yutnori v0.4.3 - Game Server
echo.
echo ===============================================
echo    AUGMENT YUTNORI v0.4.3 - WINDOWS STARTER
echo ===============================================
echo.
echo [1/3] Checking game files...
if not exist "server.js" goto MISSING_FILES
echo [2/3] Checking Node.js...
where node.exe >nul 2>nul
if errorlevel 1 goto NODE_NOT_FOUND
node -e "process.exit(parseInt(process.versions.node, 10) >= 20 ? 0 : 1)"
if errorlevel 1 goto NODE_TOO_OLD
node --version
echo [3/3] Starting game server...
echo.
echo Keep this window open while playing.
echo The browser should open automatically.
echo If not, go to http://localhost:3210
echo If port 3210 is taken, check the URL printed below.
echo Press Ctrl+C to stop the server.
echo.
set "YUT_OPEN_BROWSER=1"
node server.js
set "RESULT=%ERRORLEVEL%"
echo.
echo [INFO] Server process exited with code %RESULT%.
if not "%RESULT%"=="0" echo [ERROR] Please capture the message above.
goto FINISH

:MISSING_FILES
echo [ERROR] server.js not found.
echo Extract the FULL ZIP file first. Do not run this BAT inside the ZIP.
goto FAIL

:NODE_NOT_FOUND
echo [ERROR] Node.js is not installed or not in PATH.
echo Install Node.js 20 or newer from https://nodejs.org/
goto FAIL

:NODE_TOO_OLD
echo [ERROR] Node.js version 20 or newer is required.
node --version
echo Update Node.js at https://nodejs.org/
goto FAIL

:FAIL
set "RESULT=1"

:FINISH
echo.
echo This window will stay open so you can read any errors.
pause
exit /b %RESULT%
