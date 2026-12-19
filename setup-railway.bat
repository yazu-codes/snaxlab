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
rem       variables)
rem    6. sets secrets that aren't set yet (AUTH_SECRET is generated,
rem       you are asked for your owner email, admin password and Resend key)
rem    7. adds a *.up.railway.app address
rem    8. checks Postgres is healthy, redeploys it if not
rem    9. deploys web, waits until it's live; if it fails because of the
rem       database, repairs Postgres and retries once; then deploys cron
rem ============================================================================
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

set "PROJECT=snaxlab"
set "ENVIRONMENT=production"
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

node scripts\rw-json.mjs has-key ADMIN_PASSWORD_HASH < "%TMPJSON%"
if errorlevel 1 (
  echo.
  echo  Admin password: lets the owner emails sign in with a password ^(no email needed^).
  echo  Only a hash is stored on Railway. Press Enter to skip.
  set "SNAX_PW="
  set /p "SNAX_PW=Admin password (8+ characters): "
  if defined SNAX_PW (
    set "PWHASH="
    for /f "delims=" %%h in ('node scripts\rw-json.mjs hash-password') do set "PWHASH=%%h"
    set "SNAX_PW="
    if not defined PWHASH (
      echo [X] Could not hash the password ^(at least 8 characters^).
      goto :fail
    )
    call railway variable set "ADMIN_PASSWORD_HASH=!PWHASH!" --service web --skip-deploys >nul || goto :fail
    set "PWHASH="
    echo [ok] Admin password set
  ) else (
    echo [--] Skipped admin password
  )
) else (
  echo [ok] Admin password already set ^(to change it: railway variable delete ADMIN_PASSWORD_HASH --service web, then run this again^)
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

rem ---------- 8. Database health ----------
echo.
echo [..] Checking the Postgres database...
call :waitFor Postgres 240
if errorlevel 1 (
  echo [..] Postgres is not healthy - redeploying it...
  call :repairPostgres || goto :fail
)
echo [ok] Postgres is running

rem ---------- 9. Deploy web and watch it ----------
echo.
echo [..] Deploying web ^(build logs follow, this takes a few minutes^)...
call railway up --service web --ci
if errorlevel 1 (
  echo [X] Web build failed - see the build log above.
  goto :fail
)
echo [..] Build done. Waiting for migrations and the healthcheck...
call :waitFor web 600
if not errorlevel 1 goto :webOk

echo [X] Web deploy did not become healthy. Last deploy log lines:
call :showLogs web
findstr /i /c:"DATABASE UNREACHABLE" /c:"ECONNREFUSED" /c:"ETIMEDOUT" /c:"ENOTFOUND" /c:"not reachable" "%TMPJSON%.log" >nul
if errorlevel 1 (
  echo.
  echo  The failure doesn't look like a database problem. Paste the log above to get it fixed.
  goto :fail
)
echo.
echo [..] The web service can't reach the database - repairing Postgres and retrying once...
call :repairPostgres || goto :fail
call railway service redeploy --service web --yes || goto :fail
call :waitFor web 600
if errorlevel 1 (
  echo [X] Web still not healthy after repairing Postgres. Last deploy log lines:
  call :showLogs web
  goto :fail
)

:webOk
echo [ok] Web is live

echo [..] Deploying cron...
call railway up --service cron --detach || goto :fail
echo [ok] Cron uploaded ^(runs every 10 minutes^)

echo.
echo  Done.
if defined RW_DOMAIN echo  Open https://!RW_DOMAIN!
echo  Sign in with your owner email. Without Resend, the sign-in link is in the
echo  Railway web service logs ^(railway logs --service web^).
echo.
del "%TMPJSON%" "%TMPJSON%.log" >nul 2>&1
pause
exit /b 0

rem ============================================================================
:waitFor
rem %1 = service, %2 = timeout in seconds.
rem exit 0 = latest deployment SUCCESS, 1 = failed / no deployment / timed out
set "WF_LEFT=%~2"
set "WF_LAST="
:waitForLoop
call railway deployment list --service %~1 --json > "%TMPJSON%" 2>nul
set "WF_STATUS="
for /f "delims=" %%s in ('node scripts\rw-json.mjs latest-status ^< "%TMPJSON%"') do set "WF_STATUS=%%s"
if not defined WF_STATUS (
  echo      %~1: no deployment yet
  exit /b 1
)
if not "!WF_STATUS!"=="!WF_LAST!" echo      %~1: !WF_STATUS!
set "WF_LAST=!WF_STATUS!"
if "!WF_STATUS!"=="SUCCESS" exit /b 0
if "!WF_STATUS!"=="SLEEPING" exit /b 0
if "!WF_STATUS!"=="FAILED" exit /b 1
if "!WF_STATUS!"=="CRASHED" exit /b 1
if "!WF_STATUS!"=="REMOVED" exit /b 1
if "!WF_STATUS!"=="SKIPPED" exit /b 1
if !WF_LEFT! LEQ 0 (
  echo      %~1: still !WF_STATUS! after %~2 seconds - giving up waiting
  exit /b 1
)
ping -n 11 127.0.0.1 >nul
set /a WF_LEFT-=10
goto :waitForLoop

:repairPostgres
call railway service redeploy --service Postgres --yes >nul 2>&1 || (
  call railway service redeploy --service Postgres --from-source --yes || (
    echo [X] Could not redeploy Postgres.
    call :showLogs Postgres
    exit /b 1
  )
)
call :waitFor Postgres 300
if errorlevel 1 (
  echo [X] Postgres did not come up. Last log lines:
  call :showLogs Postgres
  exit /b 1
)
echo [ok] Postgres repaired
exit /b 0

:showLogs
rem %1 = service. Prints the last deploy log lines and keeps a copy for findstr.
call railway logs --service %~1 --deployment --lines 60 > "%TMPJSON%.log" 2>&1
type "%TMPJSON%.log"
exit /b 0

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
del "%TMPJSON%" "%TMPJSON%.log" >nul 2>&1
pause
exit /b 1
