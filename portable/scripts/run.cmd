@echo off
rem Shared runner: verifies the bundled Node.js before running a launcher script.
rem Usage: call scripts\run.cmd <script.mjs> [arguments]
setlocal EnableExtensions DisableDelayedExpansion
for %%I in ("%~dp0..") do set "APP_DIR=%%~fI"
set "NODE_EXE=%APP_DIR%\runtime\node\node.exe"
set "HASH_FILE=%APP_DIR%\runtime\node\node.exe.sha256"
set "CERTUTIL=%SystemRoot%\System32\certutil.exe"

if not exist "%NODE_EXE%" (
  echo ERROR: The bundled Node.js runtime is missing: "%NODE_EXE%"
  echo What to do: extract the application again from the original ZIP file.
  exit /b 11
)
if not exist "%HASH_FILE%" (
  echo ERROR: The runtime checksum file is missing: "%HASH_FILE%"
  echo What to do: extract the application again from the original ZIP file.
  exit /b 11
)
set "EXPECTED="
set /p EXPECTED=<"%HASH_FILE%"
set "ACTUAL="
for /f "skip=1 delims=" %%H in ('call "%CERTUTIL%" -hashfile "%NODE_EXE%" SHA256') do if not defined ACTUAL set "ACTUAL=%%H"
if defined ACTUAL set "ACTUAL=%ACTUAL: =%"
if /i not "%ACTUAL%"=="%EXPECTED%" (
  echo ERROR: The bundled Node.js runtime does not match the approved version.
  echo What to do: extract the application again from the original ZIP file. Do not replace files in the "runtime" folder.
  exit /b 11
)

set "SCRIPT=%APP_DIR%\scripts\%~1"
shift
set "ARGS="
:collect
if "%~1"=="" goto run
set ARGS=%ARGS% %1
shift
goto collect
:run
"%NODE_EXE%" "%SCRIPT%"%ARGS%
exit /b %ERRORLEVEL%
