@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Smart Meter Platform - Stop
echo Stopping Smart Meter Platform...
call "%~dp0scripts\run.cmd" stop.mjs
set "CODE=%ERRORLEVEL%"
echo.
pause
exit /b %CODE%
