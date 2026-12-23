# Makes the Google Play upload key and the settings file the build reads.
# You type the password here. It is saved only in android/keystore.properties,
# which git ignores. An existing key is never replaced.
param([string]$Folder = (Join-Path $PSScriptRoot '..\android'))
$ErrorActionPreference = 'Stop'
$Folder = (Resolve-Path $Folder).Path
$key = Join-Path $Folder 'upload.jks'
$settings = Join-Path $Folder 'keystore.properties'
if ((Test-Path $key) -or (Test-Path $settings)) {
    Write-Host "A key or its settings file is already in $Folder. Nothing was changed."
    exit 1
}
$keytool = Get-ChildItem 'C:\Program Files\Microsoft\jdk-21*\bin\keytool.exe' | Select-Object -First 1 -ExpandProperty FullName
if (-not $keytool) { Write-Host 'Java 21 was not found.'; exit 1 }

function Read-Password([string]$Prompt) {
    (New-Object System.Net.NetworkCredential('', (Read-Host $Prompt -AsSecureString))).Password
}
Write-Host 'Choose a password with at least 12 letters, numbers or symbols, and no spaces.'
Write-Host 'Save it in your password manager first. Nothing appears while you type.'
$password = Read-Password 'Password'
if ($password -cnotmatch '^[\x21-\x7E]{12,}$') { Write-Host 'That password is too short or has a space or unusual letter. Run this again.'; exit 1 }
if ($password -cne (Read-Password 'Type it again')) { Write-Host 'The two did not match. Run this again.'; exit 1 }

$env:DINER_KEY_PASSWORD = $password
try {
    & $keytool -genkeypair -keystore $key -storetype PKCS12 -alias upload -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=MrLeefy' -storepass:env DINER_KEY_PASSWORD
    if ($LASTEXITCODE -ne 0) { Write-Host 'The key was not made.'; exit 1 }
} finally { Remove-Item Env:\DINER_KEY_PASSWORD }
$saved = $password.Replace('\', '\\')
[IO.File]::WriteAllLines($settings, @('storeFile=upload.jks', "storePassword=$saved", 'keyAlias=upload', "keyPassword=$saved"))
Write-Host ''
Write-Host "Done. Your key is $key"
Write-Host 'Back up that file somewhere other than this PC.'
