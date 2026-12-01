@echo off
setlocal
if exist "%~dp0dist\Slant-0.4.4\Slant.exe" (
  start "" "%~dp0dist\Slant-0.4.4\Slant.exe"
  exit /b
)
echo Slant.exe is missing. Run pnpm build:windows from the source folder.
pause
exit /b 1
