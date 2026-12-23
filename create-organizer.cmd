@echo off
setlocal
set "ROOT=%~dp0"
pushd "%ROOT%backend\src"
python cli\create_organizer.py %*
set "EXIT_CODE=%ERRORLEVEL%"
popd
endlocal & exit /b %EXIT_CODE%
