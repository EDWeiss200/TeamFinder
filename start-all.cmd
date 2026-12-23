@echo off
setlocal
set "ROOT=%~dp0"

echo Starting TeamTinder local dev services...
start "TeamTinder backend" /D "%ROOT%backend\src" cmd /k python -m uvicorn main:app --host 127.0.0.1 --port 8001 --reload

echo Waiting for backend at http://127.0.0.1:8001/health ...
set /a tries=0
:wait_backend
curl.exe -s -f -o nul http://127.0.0.1:8001/health >nul 2>&1
if not errorlevel 1 goto backend_ready
set /a tries+=1
if %tries% GEQ 60 goto backend_timeout
timeout /t 1 /nobreak >nul
goto wait_backend

:backend_timeout
echo Backend did not respond within 60 seconds. Starting frontend anyway...
goto launch_services

:backend_ready
echo Backend is ready.

:launch_services
start "TeamTinder frontend" /D "%ROOT%frontend" cmd /k npm run dev
start "TeamTinder bot" /D "%ROOT%backend\src" cmd /k python -m bot.main

echo.
echo Backend:  http://127.0.0.1:8001  (docs: http://127.0.0.1:8001/docs)
echo Frontend: http://localhost:5173
echo Bot:      Telegram Long Polling (separate window)
echo.
echo Each service runs in its own window; close the window to stop it.
endlocal
