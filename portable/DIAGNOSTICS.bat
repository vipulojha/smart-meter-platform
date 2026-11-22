@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Smart Meter Platform - Diagnostics
echo Collecting diagnostics (no passwords or keys are included)...
echo.
call "%~dp0scripts\run.cmd" diagnostics.mjs
set "CODE=%ERRORLEVEL%"
echo.
pause
exit /b %CODE%
