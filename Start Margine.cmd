@echo off
setlocal
if exist "%~dp0dist\Margine-0.4.2\Margine.exe" (
  start "" "%~dp0dist\Margine-0.4.2\Margine.exe"
  exit /b
)
echo Margine.exe is missing. Run pnpm build:windows from the source folder.
pause
exit /b 1
