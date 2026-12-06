# مسارات المصدر (IIS) والوجهة (النسخ الاحتياطي)
$SourcePath = "C:\inetpub"
$BackupRoot = "D:\Backups\IbnSina_Reception"
$LogFile    = "$BackupRoot\backup_history.log"

# إنشاء مجلد النسخ الاحتياطي الرئيسي إذا لم يكن موجوداً
if (-not (Test-Path -Path $BackupRoot)) {
    New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
}

# تجهيز اسم الأرشيف والمجلد المؤقت بالتاريخ والساعة والدقيقة
$Timestamp  = Get-Date -Format "yyyy-MM-dd_HH-mm"
$TempFolder = Join-Path -Path $BackupRoot -ChildPath "Temp_IIS_$Timestamp"
$ZipPath    = Join-Path -Path $BackupRoot -ChildPath "IIS_Backup_$Timestamp.zip"

try {
    # 1. نسخ محتويات C:\inetpub إلى مجلد مؤقت مع استبعاد مجلد سجلات IIS (logs) لتقليل الحجم
    # /E: نسخ جميع المجلدات الفرعية بما فيها wwwroot و history و custerr
    # /XD: استبعاد مجلد السجلات C:\inetpub\logs
    # /R:2 /W:2: محاولتان فقط لتجنب التعليق إذا كان هناك ملف مفتوح
    robocopy $SourcePath $TempFolder /E /XD "$SourcePath\logs" /COPY:DAT /R:2 /W:2 /NP /NFL /NDL /LOG+:$LogFile | Out-Null

    # 2. ضغط المجلد المؤقت إلى ملف ZIP
    if (Test-Path -Path $ZipPath) {
        Remove-Item -Path $ZipPath -Force
    }
    Compress-Archive -Path "$TempFolder\*" -DestinationPath $ZipPath -CompressionLevel Optimal -Force

    # تسجيل نجاح العملية وحجم الملف في السجل
    $ZipSizeMB = [math]::Round((Get-Item $ZipPath).Length / 1MB, 2)
    Add-Content -Path $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') - Created $ZipPath ($ZipSizeMB MB)"
}
finally {
    # 3. حذف المجلد المؤقت دائماً بعد الانتهاء من الضغط
    if (Test-Path -Path $TempFolder) {
        Remove-Item -Path $TempFolder -Recurse -Force
    }
}

# حذف النسخ الأقدم من 30 يوماً تلقائياً للحفاظ على مساحة قرص D
Get-ChildItem -Path $BackupRoot -Filter "IIS_Backup_*.zip" |
    Where-Object { $_.CreationTime -lt (Get-Date).AddDays(-30) } |
    Remove-Item -Force