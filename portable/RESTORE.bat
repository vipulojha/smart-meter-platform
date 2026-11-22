@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Smart Meter Platform - Restore
echo Smart Meter Platform restore
echo.
call "%~dp0scripts\run.cmd" restore.mjs %*
set "CODE=%ERRORLEVEL%"
echo.
pause
exit /b %CODE%
