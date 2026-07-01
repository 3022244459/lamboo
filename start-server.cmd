@echo off
cd /d "%~dp0"
"D:\nodejs\node.exe" server.js > "%~dp0server-start.log" 2>&1
echo exit_code=%ERRORLEVEL% >> "%~dp0server-start.log"
