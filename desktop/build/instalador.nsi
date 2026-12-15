; Instalador do MediaTools para Windows (NSIS + Modern UI 2, em português do Brasil).
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!define APP_NAME "MediaTools"
!ifndef APP_VERSION
  !define APP_VERSION "1.0.0"
!endif
!define APP_EXE "MediaTools.exe"
!define APP_ID "com.arthurrsm.mediatools"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
!ifndef SRC
  !define SRC "..\dist\win-unpacked"
!endif

Name "${APP_NAME}"
OutFile "..\dist\MediaTools-Setup-${APP_VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
InstallDirRegKey HKCU "Software\${APP_NAME}" "InstallDir"
RequestExecutionLevel user
BrandingText "${APP_NAME} ${APP_VERSION}"
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=1046 "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=1046 "FileDescription" "Instalador do ${APP_NAME}"
VIAddVersionKey /LANG=1046 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=1046 "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=1046 "CompanyName" "Arthurrsm"
VIAddVersionKey /LANG=1046 "LegalCopyright" "Uso pessoal"

!include "MUI2.nsh"
!include "FileFunc.nsh"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "wizard.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "wizard.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "header.bmp"

!define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao instalador do ${APP_NAME}"
!define MUI_WELCOMEPAGE_TEXT "Este assistente vai instalar o ${APP_NAME} ${APP_VERSION} no seu computador.$\r$\n$\r$\nO ${APP_NAME} reúne ferramentas de vídeo, áudio, legendas e imagens, e baixa ou recorta vídeos por link (YouTube e outros sites) com o yt-dlp e o FFmpeg, que já vêm incluídos.$\r$\n$\r$\nTudo roda no seu computador. Não é preciso instalar mais nada.$\r$\n$\r$\nClique em Avançar para continuar."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "termos.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "${APP_NAME} instalado"
!define MUI_FINISHPAGE_TEXT "O ${APP_NAME} foi instalado. Você pode abri-lo pelo atalho na Área de Trabalho ou no menu Iniciar."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o ${APP_NAME} agora"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "PortugueseBR"

; Fecha o programa se estiver aberto (senão os arquivos ficam presos)
!macro CloseApp
  ; Na atualização pelo próprio programa (/S), o instalador foi aberto pelo MediaTools: espera ele fechar e
  ; não usa /T, que fecharia também o instalador (processo filho do programa).
  IfSilent 0 +5
    Sleep 3000
    nsExec::Exec 'taskkill /IM "${APP_EXE}" /F'
    Pop $0
    Goto +3
  nsExec::Exec 'taskkill /IM "${APP_EXE}" /F /T'
  Pop $0
  Sleep 800
!macroend

Section "Instalar" SecMain
  SetShellVarContext current
  !insertmacro CloseApp
  ; Remove a versão anterior (mantém as configurações do usuário, que ficam em %APPDATA%)
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  File "/oname=$INSTDIR\icon.ico" "icon.ico"

  WriteUninstaller "$INSTDIR\Desinstalar ${APP_NAME}.exe"
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortCut "$SMPROGRAMS\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0

  WriteRegStr HKCU "Software\${APP_NAME}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Arthurrsm"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Desinstalar ${APP_NAME}.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Desinstalar ${APP_NAME}.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
  ; Atualização pelo próprio programa (instalação silenciosa, /S): abre o MediaTools de novo no final
  IfSilent 0 +2
    Exec '"$INSTDIR\${APP_EXE}"'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  !insertmacro CloseApp
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\${APP_NAME}"
SectionEnd
