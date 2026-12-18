; Personalizações do instalador NSIS do electron-builder para o MediaTools.
; O instalador padrão do electron-builder (com o electron-updater) cuida de fechar o programa,
; trocar os arquivos e registrar a desinstalação. Aqui ficam só os ajustes do MediaTools.

; Sempre "só para mim" (sem pedir administrador): pula a página "para quem instalar".
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Quem instalou com o instalador antigo (até a 1.0.11) pode ter escolhido outra pasta:
; usa a mesma pasta, para a atualização substituir a instalação existente.
!macro customInit
  ReadRegStr $0 HKCU "Software\${APP_GUID}" InstallLocation
  ${if} $0 == ""
    ReadRegStr $1 HKCU "Software\MediaTools" "InstallDir"
    ${if} $1 != ""
    ${andIf} ${FileExists} "$1\MediaTools.exe"
      StrCpy $INSTDIR $1
      ; a página "para quem instalar" relê a pasta deste registro
      WriteRegStr HKCU "Software\${APP_GUID}" InstallLocation $1
    ${endIf}
  ${endIf}
!macroend

; Boas-vindas (não aparece nas atualizações feitas pelo próprio programa).
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao instalador do ${PRODUCT_NAME}"
  !define MUI_WELCOMEPAGE_TEXT "Este assistente vai instalar o ${PRODUCT_NAME} ${VERSION} no seu computador.$\r$\n$\r$\nO ${PRODUCT_NAME} reúne ferramentas de vídeo, áudio, legendas e imagens, e baixa ou recorta vídeos por link (YouTube e outros sites) com o yt-dlp e o FFmpeg, que já vêm incluídos.$\r$\n$\r$\nTudo roda no seu computador. Não é preciso instalar mais nada.$\r$\n$\r$\nClique em Avançar para continuar."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customInstall
  ; Restos do instalador antigo (até a 1.0.11)
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.arthurrsm.mediatools"
  DeleteRegKey HKCU "Software\MediaTools"
  Delete "$INSTDIR\Desinstalar MediaTools.exe"
  Delete "$INSTDIR\icon.ico"
  ; Aviso "atualização em andamento" que o programa deixa antes de fechar
  Delete "$APPDATA\mediatools-local\atualizando.json"
  ; A 1.0.11 roda o instalador com /S sem --force-run: abre o programa no fim mesmo assim.
  ${if} ${Silent}
  ${andIfNot} ${isForceRun}
    HideWindow
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
  ${endIf}
!macroend

; Página final: nas atualizações feitas pelo programa, fecha o instalador sozinho.
; "Reiniciar e atualizar" (--force-run): abre o MediaTools de novo. Instalação ao fechar o programa: não reabre.
!macro customFinishPage
  Function mtFinishPre
    ${if} ${isUpdated}
      ${if} ${isForceRun}
        HideWindow
        ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
      ${endIf}
      Abort
    ${endIf}
  FunctionEnd

  Function StartApp
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_PRE mtFinishPre
  !define MUI_FINISHPAGE_TITLE "${PRODUCT_NAME} instalado"
  !define MUI_FINISHPAGE_TEXT "O ${PRODUCT_NAME} foi instalado. Você pode abri-lo pelo atalho na Área de Trabalho ou no menu Iniciar."
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Abrir o ${PRODUCT_NAME} agora"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !insertmacro MUI_PAGE_FINISH
!macroend
