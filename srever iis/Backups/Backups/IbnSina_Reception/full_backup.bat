@echo off
setlocal

set "SITE_DIR=C:\inetpub\wwwroot\ibnsina_reception"
set "DATA_DIR=C:\IbnSina_LocalStore"
set "BACKUP_ROOT=D:\Backups\Full_System"

for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm"') do set "STAMP=%%i"
set "TEMP_DIR=%BACKUP_ROOT%\Temp_%STAMP%"
set "ZIP_FILE=%BACKUP_ROOT%\IbnSina_FullSystem_%STAMP%.zip"

if not exist "%BACKUP_ROOT%" mkdir "%BACKUP_ROOT%"
mkdir "%TEMP_DIR%\Site"

robocopy "%SITE_DIR%" "%TEMP_DIR%\Site" /E /R:2 /W:2 /NFL /NDL /NJH /NJS >nul

if exist "%DATA_DIR%" (
    mkdir "%TEMP_DIR%\LocalStore"
    robocopy "%DATA_DIR%" "%TEMP_DIR%\LocalStore" /E /R:2 /W:2 /NFL /NDL /NJH /NJS >nul
)

powershell -NoProfile -Command "Compress-Archive -Path '%TEMP_DIR%\*' -DestinationPath '%ZIP_FILE%' -Force"
rd /s /q "%TEMP_DIR%"

:: حذف ملفات السيستم الكامل الأقدم من 15 يوماً للحفاظ على مساحة القرص D
forfiles /p "%BACKUP_ROOT%" /m "IbnSina_FullSystem_*.zip" /d -15 /c "cmd /c del /q @path" 2>nul

echo [%STAMP%] Full system backup saved: %ZIP_FILE% >> "%BACKUP_ROOT%\full_backup_log.txt"
endlocal