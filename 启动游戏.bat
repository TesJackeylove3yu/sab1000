@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE_BIN=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" (
    set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
  ) else if exist "%LocalAppData%\Programs\nodejs\node.exe" (
    set "NODE_BIN=%LocalAppData%\Programs\nodejs\node.exe"
  ) else (
    echo Node.js not found. Please install Node.js LTS.
    pause
    exit /b 1
  )
)
"%NODE_BIN%" "%~dp0scripts\launch-game.mjs"
if errorlevel 1 (
  echo.
  pause
)
