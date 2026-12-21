@echo off
cd /d "%~dp0"
call npm install --no-audit --no-fund
call npx --yes @electron/packager . "Glass Folders" --platform=win32 --arch=x64 --out=dist --overwrite --icon=assets/icon.ico --ignore="^/dist" --ignore="^/_run.bat" --ignore="\.vbs$"
echo.
echo Listo. Abre la carpeta dist\Glass Folders-win32-x64 y ejecuta "Glass Folders.exe" (sin terminal).
echo Puedes crear un acceso directo a ese .exe en el escritorio.
pause
