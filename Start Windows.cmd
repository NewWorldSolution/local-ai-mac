@echo off
setlocal
where py.exe >nul 2>nul
if errorlevel 1 (
  python.exe -I -B -S "%~dp0portable\server.py"
) else (
  py.exe -3 -I -B -S "%~dp0portable\server.py"
)
if errorlevel 1 (
  echo Check that Python 3.10 or later is installed and the ZIP is fully extracted.
  pause
)
