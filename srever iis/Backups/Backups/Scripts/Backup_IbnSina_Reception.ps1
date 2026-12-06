# مسارات المصدر والوجهة
$SourcePath = "C:\IbnSina_LocalStore"
$BackupRoot = "D:\Backups\IbnSina_Reception"
$LogFile    = "$BackupRoot\backup_history.log"

# إنشاء مجلد النسخ الاحتياطي الرئيسي إذا لم يكن موجوداً
if (-not (Test-Path -Path $BackupRoot)) {
    New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
}

# إنشاء مجلد فرعي بالتاريخ والساعة والدقيقة لكل نسخة (3 مرات يومياً بدون استبدال)
$Timestamp   = Get-Date -Format "yyyy-MM-dd_HH-mm"
$Destination = Join-Path -Path $BackupRoot -ChildPath "Backup_$Timestamp"

# نسخ جميع الملفات والمجلدات الفرعية بأمان (مناسب لملفات IIS المفتوحة)
# /E: نسخ كل المجلدات الفرعية بما فيها الفارغة
# /R:2 /W:2: محاولتان فقط بانتظار ثانيتين لتجنب التعليق إذا كان ملف قيد الكتابة
robocopy $SourcePath $Destination /E /COPY:DAT /R:2 /W:2 /NP /NFL /NDL /LOG+:$LogFile

# (اختياري) حذف النسخ الأقدم من 30 يوماً تلقائياً لتوفير المساحة على قرص D
Get-ChildItem -Path $BackupRoot -Directory -Filter "Backup_*" |
    Where-Object { $_.CreationTime -lt (Get-Date).AddDays(-30) } |
    Remove-Item -Recurse -Force