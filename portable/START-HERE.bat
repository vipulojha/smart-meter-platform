@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Smart Meter Platform - Running
echo Smart Meter Platform
echo Starting... keep this window open while you use the application.
echo.
call "%~dp0scripts\run.cmd" launcher.mjs start
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" (
  echo.
  echo Finished with error code %CODE%. See the message above.
  pause
)
exit /b %CODE%
