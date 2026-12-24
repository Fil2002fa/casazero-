@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Manca Node.js. Installalo da https://nodejs.org e riprova.
  pause
  exit /b 1
)
if not exist node_modules\@electric-sql (
  echo Installo quello che serve, solo la prima volta...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Installazione non riuscita. Manda a Claude le righe qui sopra.
    pause
    exit /b 1
  )
)
call npm run lab
pause
