@echo off
set "PATH=C:\server\node22;%PATH%"
cd /d "%~dp0"
echo ========================================================
echo   Starting DreamTearsHub on http://localhost:3000
echo ========================================================
node.exe node_modules\next\dist\bin\next dev -p 3000
pause

