@echo off
rem Stops the application started with START-WINDOWS.bat.
setlocal EnableExtensions DisableDelayedExpansion
if not exist "%~dp0build\portable-app\STOP.bat" (
  echo The application has not been set up in this folder yet. Nothing to stop.
  exit /b 0
)
call "%~dp0build\portable-app\STOP.bat"
exit /b %ERRORLEVEL%
