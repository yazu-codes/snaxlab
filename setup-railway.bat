@echo off
rem ============================================================================
rem  SNAX Lab - one-click Railway setup and deploy (Windows)
rem
rem  Safe to run again at any time. Each run:
rem    1. checks Node.js and the Railway CLI (installs the CLI if missing)
rem    2. signs you in to Railway if needed
rem    3. finds the "snaxlab" project, or creates it
rem    4. checks the services Postgres, web and cron, and creates any missing
rem    5. applies .railway\railway.ts (build/start commands, cron schedule,
rem       variables, snaxlab.bg domain)
rem    6. sets secrets that aren't set yet (AUTH_SECRET is generated,
rem       you are asked for your owner email and optional Resend key)
rem    7. adds a *.up.railway.app address, deploys web and cron, and shows
rem       the DNS records for snaxlab.bg
rem ============================================================================
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

set "PROJECT=snaxlab"
set "ENVIRONMENT=production"
set "DOMAIN=snaxlab.bg"
set "TMPJSON=%TEMP%\snax-railway-%RANDOM%.json"

echo.
echo  SNAX Lab - Railway setup
echo  ------------------------
echo.

rem ---------- 1. Tools ----------
where node >nul 2>&1 || (
  echo [X] Node.js is not installed. Install Node 22 LTS from https://nodejs.org and run this again.
  goto :fail
)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%v"
if !NODE_MAJOR! LSS 22 (
  echo [X] Node.js 22 or newer is required ^(you have !NODE_MAJOR!^). Update from https://nodejs.org
  goto :fail
)
echo [ok] Node.js !NODE_MAJOR!

where railway >nul 2>&1 || (
  echo [..] Installing the Railway CLI...
  call npm install -g @railway/cli@latest || goto :fail
)
for /f "tokens=2" %%v in ('railway --version') do set "RW_VERSION=%%v"
echo [ok] Railway CLI !RW_VERSION!
rem Infrastructure as Code needs CLI 5.42.1 or newer.
node scripts\rw-json.mjs version-ok 5.42.1 !RW_VERSION! || (
  echo [..] Updating the Railway CLI ^(5.42.1+ needed^)...
  call npm install -g @railway/cli@latest || goto :fail
)

if not exist node_modules\railway (
  echo [..] Installing project dependencies ^(npm ci^)...
  call npm ci || goto :fail
)

rem ---------- 2. Sign in ----------
call railway whoami >nul 2>&1 || (
  echo [..] Opening the browser to sign in to Railway...
  call railway login || goto :fail
)
for /f "delims=" %%u in ('railway whoami 2^>nul') do set "WHO=%%u"
echo [ok] !WHO!

rem ---------- 3. Project ----------
call railway list --json > "%TMPJSON%" 2>nul || goto :fail
set "PROJECT_ID="
for /f "delims=" %%i in ('node scripts\rw-json.mjs project-id %PROJECT% ^< "%TMPJSON%"') do set "PROJECT_ID=%%i"
if defined PROJECT_ID (
  echo [ok] Project "%PROJECT%" exists ^(!PROJECT_ID!^)
  call railway link --project !PROJECT_ID! --environment %ENVIRONMENT% >nul || goto :fail
) else (
  echo [..] Project "%PROJECT%" not found - creating it...
  call railway init --name %PROJECT% || goto :fail
  echo [ok] Project created
)

rem ---------- 4. Services ----------
call :listServices || goto :fail
call :ensureService Postgres "--database postgres" || goto :fail
call :ensureService web "--service web" || goto :fail
call :ensureService cron "--service cron" || goto :fail

rem ---------- 5. Infrastructure as Code ----------
echo.
echo [..] Applying .railway\railway.ts ...
call railway config apply --yes
if errorlevel 1 (
  echo [X] railway config apply failed. If it says a change is destructive, read the plan above;
  echo     run "railway config apply --confirm-destructive" yourself only if you're sure.
  goto :fail
)
echo [ok] Infrastructure applied

call :listServices || goto :fail
for %%s in (Postgres web cron) do (
  node scripts\rw-json.mjs has-service %%s < "%TMPJSON%" || (
    echo [X] Service %%s is still missing after apply.
    goto :fail
  )
)
echo [ok] Services Postgres, web and cron are all present

rem ---------- 6. Secrets ----------
echo.
call railway variable list --service web --json > "%TMPJSON%" 2>nul || goto :fail

node scripts\rw-json.mjs has-key AUTH_SECRET < "%TMPJSON%"
if errorlevel 1 (
  for /f "delims=" %%k in ('node scripts\rw-json.mjs gen-secret') do set "GEN=%%k"
  call railway variable set "AUTH_SECRET=!GEN!" --service web --skip-deploys >nul || goto :fail
  set "GEN="
  echo [ok] AUTH_SECRET generated
) else (
  echo [ok] AUTH_SECRET already set
)

node scripts\rw-json.mjs has-key OWNER_EMAILS < "%TMPJSON%"
if errorlevel 1 (
  set "OWNER="
  set /p "OWNER=Owner email(s) - comma separated, these become owners when they sign in: "
  if not defined OWNER (
    echo [X] An owner email is required.
    goto :fail
  )
  call railway variable set "OWNER_EMAILS=!OWNER!" --service web --skip-deploys >nul || goto :fail
  echo [ok] OWNER_EMAILS set
) else (
  echo [ok] OWNER_EMAILS already set
)

node scripts\rw-json.mjs has-key RESEND_API_KEY < "%TMPJSON%"
if errorlevel 1 (
  set "RESEND="
  echo.
  echo  Resend sends sign-in links and reminders. Without it, sign-in links only
  echo  appear in the web service logs on Railway.
  set /p "RESEND=Resend API key (re_...), or press Enter to skip for now: "
  if defined RESEND (
    call railway variable set "RESEND_API_KEY=!RESEND!" --service web --skip-deploys >nul || goto :fail
    call railway variable set "RESEND_API_KEY=!RESEND!" --service cron --skip-deploys >nul || goto :fail
    set "RESEND="
    echo [ok] RESEND_API_KEY set on web and cron
  ) else (
    echo [--] Skipped Resend - run this script again later to add it
  )
) else (
  echo [ok] RESEND_API_KEY already set
)

rem ---------- 7. Domains and deploy ----------
echo.
call railway domain list --service web --json > "%TMPJSON%" 2>nul
set "RW_DOMAIN="
for /f "delims=" %%d in ('node scripts\rw-json.mjs railway-domain ^< "%TMPJSON%"') do set "RW_DOMAIN=%%d"
if not defined RW_DOMAIN (
  echo [..] Adding a Railway address for the web service...
  call railway domain --service web --port 8080 || goto :fail
  call railway domain list --service web --json > "%TMPJSON%" 2>nul
  for /f "delims=" %%d in ('node scripts\rw-json.mjs railway-domain ^< "%TMPJSON%"') do set "RW_DOMAIN=%%d"
)
if defined RW_DOMAIN echo [ok] Railway address: https://!RW_DOMAIN!

echo.
echo [..] Deploying web ^(build logs follow, this takes a few minutes^)...
call railway up --service web --ci
if errorlevel 1 (
  echo [X] Web deploy failed - see the build log above.
  goto :fail
)
echo [ok] Web deployed

echo [..] Deploying cron...
call railway up --service cron --detach || goto :fail
echo [ok] Cron uploaded ^(runs every 10 minutes^)

echo.
echo  DNS for %DOMAIN% - add these records at your domain registrar:
echo  ---------------------------------------------------------------
call railway domain status %DOMAIN% --service web

echo.
echo  Done.
if defined RW_DOMAIN echo  Open https://!RW_DOMAIN! now, or https://%DOMAIN% once DNS is live.
echo  Sign in with your owner email. Without Resend, the sign-in link is in the
echo  Railway web service logs ^(railway logs --service web^).
echo.
del "%TMPJSON%" >nul 2>&1
pause
exit /b 0

rem ============================================================================
:listServices
call railway service list --json > "%TMPJSON%" 2>nul
if errorlevel 1 (
  rem Older CLIs: fall back to status output.
  call railway status --json > "%TMPJSON%" 2>nul || exit /b 1
)
exit /b 0

:ensureService
rem %1 = service name, %2 = arguments for "railway add"
node scripts\rw-json.mjs has-service %~1 < "%TMPJSON%"
if errorlevel 1 (
  echo [..] Service %~1 is missing - creating it...
  call railway add %~2 || exit /b 1
  echo [ok] Service %~1 created
  call :listServices
) else (
  echo [ok] Service %~1 exists
)
exit /b 0

:fail
echo.
echo  Setup stopped. Fix the problem above and run setup-railway.bat again -
echo  it picks up where it left off.
del "%TMPJSON%" >nul 2>&1
pause
exit /b 1
