@echo off
title PortfolioAI Full Stack
cd /d "%~dp0"
echo.
echo  PORTFOLIOAI - FULL STACK ROSE GOLD EDITION
echo  ------------------------------------------
if not exist .env copy .env.example .env >nul
if not exist node_modules (
  echo Installing project dependencies. This may take a few minutes...
  call npm install
  if errorlevel 1 (
    echo.
    echo Installation failed. Check internet access and Node.js.
    pause
    exit /b 1
  )
)
echo.
echo Starting frontend and backend...
echo Frontend: http://localhost:5173
echo API:      http://localhost:4000
echo Keep this window open while using PortfolioAI.
echo.
call npm run dev
pause
