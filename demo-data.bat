@echo off
rem ============================================================================
rem  SNAX Lab - demo data on Railway
rem
rem    demo-data.bat           create (or re-create) the demo family
rem    demo-data.bat remove    delete it again
rem
rem  Creates 1 parent (demo.parent@snaxlab.test, password printed at the end)
rem  with 3 children:
rem    Mila   gluten allergy    PAID subscription, meals already chosen
rem    Boris  milk + eggs       PENDING subscription (waiting for payment)
rem    Ema    no allergies      no subscription, one card purchase
rem  Adds demo menu items and daily menus only if the menu is empty.
rem  Run setup-railway.bat first (it links this folder to the project).
rem ============================================================================
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
chcp 65001 >nul

set "ARG="
if /i "%~1"=="remove" set "ARG=--remove"
set "TMPJSON=%TEMP%\snax-demo-%RANDOM%.json"

where railway >nul 2>&1 || (
  echo [X] Railway CLI not found. Run setup-railway.bat first.
  goto :fail
)
call railway status >nul 2>&1 || (
  echo [X] This folder isn't linked to a Railway project. Run setup-railway.bat first.
  goto :fail
)
if not exist node_modules\pg (
  echo [..] Installing project dependencies ^(npm ci^)...
  call npm ci || goto :fail
)

rem ---- 1. Run from this PC through Postgres' public address, if it has one ----
call railway variable list --service Postgres --json > "%TMPJSON%" 2>nul
set "PUBLIC_DB="
for /f "delims=" %%u in ('node scripts\rw-json.mjs get-key DATABASE_PUBLIC_URL ^< "%TMPJSON%"') do set "PUBLIC_DB=%%u"
del "%TMPJSON%" >nul 2>&1

if defined PUBLIC_DB (
  echo [..] Connecting to the Railway database from this PC...
  set "DATABASE_URL=!PUBLIC_DB!"
  call npm run --silent demo -- %ARG%
  if not errorlevel 1 goto :done
  echo [..] That didn't work - trying inside the web service instead...
)

rem ---- 2. Otherwise run inside the deployed web service ----
echo [..] Running inside the Railway web service ^(railway ssh^)...
call railway ssh --service web -- npm run --silent demo -- %ARG%
if errorlevel 1 (
  echo.
  echo [X] Could not run the demo script on Railway.
  echo     If the web service was deployed before this script existed, run
  echo     setup-railway.bat once to deploy the latest code, then try again.
  goto :fail
)

:done
echo.
pause
exit /b 0

:fail
echo.
pause
exit /b 1
