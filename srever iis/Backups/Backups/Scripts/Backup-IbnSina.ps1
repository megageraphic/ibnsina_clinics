$TaskName = "IbnSina_Daily_Backup_3x"
$ScriptPath = "C:\Scripts\Backup-IbnSina.ps1"

$Action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$ScriptPath`" -SourcePath `"C:\inetpub\wwwroot\ibnsina_reception`" -BackupRoot `"D:\Backups\IbnSina_Reception`" -RetentionDays 14"

$Triggers = @(
    (New-ScheduledTaskTrigger -Daily -At "08:00")
    (New-ScheduledTaskTrigger -Daily -At "15:00")
    (New-ScheduledTaskTrigger -Daily -At "23:00")
)

$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Triggers -Settings $Settings -RunLevel Highest -Force