@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js LTS from https://nodejs.org and open this file again.
  pause
  exit /b
)
start "" http://localhost:3000
node server.js
pause
