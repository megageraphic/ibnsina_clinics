@echo off
setlocal

set "BACKUP_ROOT=D:\Backups\IbnSina_Reception"

for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm-ss"') do set "STAMP=%%i"
set "DEST=%BACKUP_ROOT%\Backup_%STAMP%"

if not exist "%BACKUP_ROOT%" mkdir "%BACKUP_ROOT%"
mkdir "%DEST%"

set "FOUND=0"

:: 1. فحص C:\IbnSina_LocalStore مباشرة
if exist "C:\IbnSina_LocalStore\*.json" (
    copy /Y "C:\IbnSina_LocalStore\*.json" "%DEST%\" >nul
    set "FOUND=1"
    echo [%STAMP%] Copied JSON files from C:\IbnSina_LocalStore >> "%BACKUP_ROOT%\backup_log.txt"
)

:: 2. فحص C:\IbnSina_LocalStore\data
if exist "C:\IbnSina_LocalStore\data\*.json" (
    copy /Y "C:\IbnSina_LocalStore\data\*.json" "%DEST%\" >nul
    set "FOUND=1"
    echo [%STAMP%] Copied JSON files from C:\IbnSina_LocalStore\data >> "%BACKUP_ROOT%\backup_log.txt"
)

:: 3. فحص C:\inetpub\wwwroot\ibnsina_reception\data
if exist "C:\inetpub\wwwroot\ibnsina_reception\data\*.json" (
    copy /Y "C:\inetpub\wwwroot\ibnsina_reception\data\*.json" "%DEST%\" >nul
    set "FOUND=1"
    echo [%STAMP%] Copied JSON files from wwwroot\ibnsina_reception\data >> "%BACKUP_ROOT%\backup_log.txt"
)

:: إذا لم يجد ملفات، يحذف المجلد الفارغ ويسجل تنبيهاً
if "%FOUND%"=="0" (
    rd /s /q "%DEST%" 2>nul
    echo [%STAMP%] WARNING: No .json files found in standard paths! >> "%BACKUP_ROOT%\backup_log.txt"
)

:: حذف النسخ الأقدم من 30 يوماً تلقائياً
forfiles /p "%BACKUP_ROOT%" /d -30 /c "cmd /c if @isdir==TRUE rd /s /q @path" 2>nul

endlocal