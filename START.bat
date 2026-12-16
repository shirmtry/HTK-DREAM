@echo off
setlocal
cd /d "%~dp0"
title HTK DREAM - Nha o 3D
where node >nul 2>nul
if errorlevel 1 (
  echo Can cai Node.js 22.12 tro len de chay du an.
  pause
  exit /b 1
)
if not exist node_modules (
  for %%I in (node.exe) do set "NEST_NODE_DIR=%%~dp$PATH:I"
  call :install_dependencies
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Mo trinh duyet tai http://127.0.0.1:5173
node node_modules\vite\bin\vite.js --host 127.0.0.1 --port 5173 --strictPort --open
pause
exit /b

:install_dependencies
node "%NEST_NODE_DIR%node_modules\npm\bin\npm-cli.js" install
exit /b %errorlevel%
