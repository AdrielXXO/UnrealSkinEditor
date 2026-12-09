@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo ERROR: no se encontro node en el PATH.
  echo Instala Node.js y volve a intentar.
  pause
  exit /b 1
)
where npm >nul 2>&1
if errorlevel 1 (
  echo ERROR: no se encontro npm en el PATH.
  echo Instala Node.js ^(incluye npm^) y volve a intentar.
  pause
  exit /b 1
)

set "LOCK=package-lock.json"
set "LOCK_COPY=node_modules\.build-windows-lock"
set "NEED_CI=0"

if not exist "node_modules\" set "NEED_CI=1"
if not exist "%LOCK%" (
  echo ERROR: falta %LOCK%.
  pause
  exit /b 1
)
if "%NEED_CI%"=="0" (
  if not exist "%LOCK_COPY%" (
    set "NEED_CI=1"
  ) else (
    fc /b "%LOCK%" "%LOCK_COPY%" >nul 2>&1
    if errorlevel 1 set "NEED_CI=1"
  )
)

if "%NEED_CI%"=="1" (
  echo Instalando dependencias ^(npm ci^)...
  call npm ci
  if errorlevel 1 (
    echo ERROR: npm ci fallo.
    pause
    exit /b 1
  )
  copy /y "%LOCK%" "%LOCK_COPY%" >nul
)

if exist "Build-Windows\" (
  echo Limpiando Build-Windows...
  rmdir /s /q "Build-Windows"
)

echo Empaquetando UnrealSkinEditor...
call npm run dist:win
if errorlevel 1 (
  echo ERROR: dist:win fallo.
  pause
  exit /b 1
)

set "EXE="
for %%F in ("Build-Windows\*-portable.exe") do set "EXE=%%~fF"
if "%EXE%"=="" (
  echo ERROR: no se genero el .exe portable en Build-Windows.
  pause
  exit /b 1
)

echo.
echo Listo: %EXE%
explorer "Build-Windows"
pause
exit /b 0
