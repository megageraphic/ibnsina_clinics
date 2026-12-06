# مسارات المصدر والوجهة
$SourcePath = "C:\IbnSina_LocalStore"
$BackupRoot = "D:\Backups\IbnSina_Reception"
$LogFile    = "$BackupRoot\backup_history.log"

# إنشاء مجلد النسخ الاحتياطي الرئيسي إذا لم يكن موجوداً
if (-not (Test-Path -Path $BackupRoot)) {
    New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
}

# تجهيز اسم الأرشيف والمجلد المؤقت بالتاريخ والوقت
$Timestamp  = Get-Date -Format "yyyy-MM-dd_HH-mm"
$TempFolder = Join-Path -Path $BackupRoot -ChildPath "Temp_$Timestamp"
$ZipPath    = Join-Path -Path $BackupRoot -ChildPath "Backup_$Timestamp.zip"

try {
    # 1. نسخ الملفات إلى مجلد مؤقت لتجنب أخطاء الملفات المفتوحة أثناء الضغط
    robocopy $SourcePath $TempFolder /E /COPY:DAT /R:2 /W:2 /NP /NFL /NDL /LOG+:$LogFile | Out-Null

    # 2. ضغط المجلد المؤقت إلى ملف ZIP
    if (Test-Path -Path $ZipPath) {
        Remove-Item -Path $ZipPath -Force
    }
    Compress-Archive -Path "$TempFolder\*" -DestinationPath $ZipPath -CompressionLevel Optimal -Force

    # تسجيل نجاح الضغط في ملف السجل
    $ZipSizeMB = [math]::Round((Get-Item $ZipPath).Length / 1MB, 2)
    Add-Content -Path $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') - Created $ZipPath ($ZipSizeMB MB)"
}
finally {
    # 3. حذف المجلد المؤقت دائماً حتى لو حدث خطأ
    if (Test-Path -Path $TempFolder) {
        Remove-Item -Path $TempFolder -Recurse -Force
    }
}

# (اختياري) حذف ملفات ZIP الأقدم من 30 يوماً تلقائياً
Get-ChildItem -Path $BackupRoot -Filter "Backup_*.zip" |
    Where-Object { $_.CreationTime -lt (Get-Date).AddDays(-30) } |
    Remove-Item -Force