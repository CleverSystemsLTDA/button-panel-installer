# A versao do package.json, a do src\update.json e o canal do src\main.js sao trocados a mao e
# tem de combinar. Se nao combinam, o build para aqui.
!ifndef BUILD_UNINSTALLER
  !system 'node "${PROJECT_DIR}\scripts\conferir-versao.js" "${VERSION}"' = 0
!endif

# Ponte Electron -> Rust: customInit e customInstall (ver ponte.nsh)
!include "${PROJECT_DIR}\ponte.nsh"

!macro preInit
  SetRegView 64
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "C:\buttonpanel"
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "C:\buttonpanel"
  SetRegView 32
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "C:\buttonpanel"
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "C:\buttonpanel"
!macroend

!macro customRemoveFiles
${if} ${isUpdated}
  !insertmacro quitSuccess
${else}
  RMDir /r $INSTDIR
${endIf}
!macroend

