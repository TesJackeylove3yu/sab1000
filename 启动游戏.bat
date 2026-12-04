@echo off
chcp 65001 >nul
cd /d "%~dp0"
node scripts\launch-game.mjs
if errorlevel 1 (
  echo.
  echo 启动出错，请检查 Node.js 是否已正确安装。
  pause
)
