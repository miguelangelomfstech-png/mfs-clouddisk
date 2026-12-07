; Instala o WinFsp automaticamente junto com o MFS CloudDisk caso ainda não esteja no sistema.
!macro customInstall
  IfFileExists "$PROGRAMFILES32\WinFsp\bin\winfsp-x64.dll" mfs_winfsp_ok 0
  IfFileExists "$PROGRAMFILES64\WinFsp\bin\winfsp-x64.dll" mfs_winfsp_ok 0
  IfFileExists "$INSTDIR\resources\vendor\winfsp.msi" 0 mfs_winfsp_ok
    DetailPrint "Instalando o WinFsp (driver de unidade virtual)..."
    ExecWait '"$SYSDIR\msiexec.exe" /i "$INSTDIR\resources\vendor\winfsp.msi" /passive /norestart' $0
    DetailPrint "WinFsp: código $0"
  mfs_winfsp_ok:
!macroend
