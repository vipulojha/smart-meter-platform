@echo off
rem Clone-and-run entry point for Windows 11 x64. Needs internet the first time only.
rem   START-WINDOWS.bat           set up once (pinned Node.js and MongoDB, npm ci, build), then start
rem   START-WINDOWS.bat rebuild   rebuild after the source code changed
rem The supervisor ZIP does not use this file; it starts with START-HERE.bat.
setlocal EnableExtensions DisableDelayedExpansion
title Smart Meter Platform - Setup
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0portable\tools\setup-from-clone.ps1" %1
if errorlevel 1 (
  echo.
  echo Setup did not finish. Nothing in your application data was changed.
  pause
  exit /b 1
)
call "%~dp0build\portable-app\START-HERE.bat"
exit /b %ERRORLEVEL%
