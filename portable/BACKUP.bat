@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Smart Meter Platform - Backup
echo Smart Meter Platform backup
echo.
call "%~dp0scripts\run.cmd" backup.mjs
set "CODE=%ERRORLEVEL%"
echo.
pause
exit /b %CODE%
