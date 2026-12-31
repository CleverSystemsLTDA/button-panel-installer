# Origem: clever-rs v0.4.0, ponte-nsis\ponte.nsh. Nao edite a copia: conserte la e copie de novo.
#
# Ponte Electron -> Rust (desenho-atualizador.md §11.5 e §11.12 do s3-client-rs).
#
# --- O PRODUTO -------------------------------------------------------------------------------------
# Tudo o que muda de um produto para outro está neste bloco, e só nele. Quem escolhe é o productName
# do package.json (o electron-builder passa como PRODUCT_NAME), então a cópia é igual em todo repo.
# Os nomes são os da ficha do instalador Rust: um teste do clever-instalador compara.
#
#   PONTE_NOME            o `nome` da ficha: <nome>-instalador.exe e C:\ProgramData\<nome>-ponte
#   PONTE_LANCADOR        o exe que o NSIS abre quando o Rust foi instalado
#   PONTE_RAIZ            a pasta do produto (o teste troca)
#   PONTE_MAPA_<canal>    canal do Electron (o sufixo da versão, "2.6.4-beta") -> canal do Rust, que
#                         só tem beta e latest. Canal sem mapa (test, sem sufixo): sem ponte.

!define /ifndef PONTE_PRODUTO "${PRODUCT_NAME}"

!if "${PONTE_PRODUTO}" == "s3client"
  !define PONTE_NOME "s3client"
  !define PONTE_LANCADOR "s3client.exe"
  !define /ifndef PONTE_RAIZ "C:\s3client"
  !define PONTE_MAPA_alpha "beta"
  !define PONTE_MAPA_v3alpha "beta"
  !define PONTE_MAPA_v3beta "beta"
  !define PONTE_MAPA_beta "beta"
  !define PONTE_MAPA_latest "latest"
!endif

!if "${PONTE_PRODUTO}" == "button-panel"
  !define PONTE_NOME "button-panel"
  !define PONTE_LANCADOR "button-panel.exe"
  !define /ifndef PONTE_RAIZ "C:\buttonpanel"
  !define PONTE_MAPA_v2alpha "beta"
  !define PONTE_MAPA_v2beta "beta"
  !define PONTE_MAPA_v2 "latest"
  !define PONTE_MAPA_alpha "beta"
  !define PONTE_MAPA_beta "beta"
  !define PONTE_MAPA_latest "latest"
!endif

!ifndef PONTE_NOME
  !error "[PONTE_ERRO] ponte.nsh nao conhece o produto '${PONTE_PRODUTO}': ponha o bloco dele no topo"
!endif

# --- COMUM A TODOS ----------------------------------------------------------------------------------
#
# O instalador Rust vai dentro deste NSIS. No começo (customInit) o NSIS o roda, só em
# Windows 10+ x64, e decide pelo código de saída:
#
#   0          Rust instalado: abre o lançador como o usuário e sai (Quit), sem instalar o
#              Electron. Se o exe não está lá, trata como falha.
#   10, 11     não é para este Windows / não tentar mais: segue, é uma atualização Electron normal.
#   ExecWait falhou (não abriu, por exemplo Windows de 32 bits): segue, como acima.
#   outro (20, 21, 64, queda...): segue instalando o Electron e, no customInstall,
#              depois de extrair o Electron, chama `--concluir-volta` (o Rust decide pelo ponte.json).
#
# `--sem-ponte` na linha de comando desliga tudo (é como a tarefa da ponte reinstala só o Electron).
#
# Num canal sem mapa este arquivo não gera nada e o build não pede o instalador Rust. Nos canais com
# ponte o build FALHA se o instalador Rust não estiver no disco, se o SHA-256 não bater ou se ele for
# de outro canal (scripts/instalador-rust.js). Nada é baixado.
#
# A janela "Atualizando o <produto>. Não desligue o computador." é do próprio instalador Rust
# (uma janela Win32 sem botão); o NSIS não mostra nada nesta etapa.
#
# Para teste também dá para trocar a PONTE_GUARDA.

!include LogicLib.nsh
!include x64.nsh

!define /ifndef PONTE_GUARDA "C:\ProgramData\${PONTE_NOME}-ponte"
!define PONTE_EXE_NOME "${PONTE_NOME}-instalador.exe"

!ifndef BUILD_UNINSTALLER
  # canal = o que vem depois do "-" na versão ("2.6.4-beta" -> "beta")
  # PONTE_CANAL_RUST = o que vai no --canal do instalador Rust; só existe nos canais com ponte
  !searchparse /noerrors "${VERSION}" "-" PONTE_CANAL_
  !ifdef PONTE_CANAL_
    !ifdef PONTE_MAPA_${PONTE_CANAL_}
      !define PONTE_CANAL_RUST "${PONTE_MAPA_${PONTE_CANAL_}}"
      !define PONTE_ATIVA
    !endif
  !endif
!endif

!ifdef PONTE_ATIVA
  # Confere o arquivo, o hash e o canal e grava o caminho num .nsh. Falha o build com mensagem clara.
  !system 'node "${PROJECT_DIR}\scripts\instalador-rust.js" "${PROJECT_DIR}\build\ponte-rust.nsh" "${PONTE_NOME}" "${PONTE_CANAL_RUST}"' = 0
  !include "${PROJECT_DIR}\build\ponte-rust.nsh"

  Var /GLOBAL ponteCodigo
  Var /GLOBAL ponteVolta
  Var /GLOBAL ponteTmp

  !macro ponteInicio
    StrCpy $ponteVolta ""
    ${StdUtils.TestParameter} $ponteTmp "sem-ponte"
    ${If} $ponteTmp != "true"
      # Só um filtro, para não rodar nada à toa num Windows 7/8 ou de 32 bits.
      # Quem decide é o instalador Rust (código 10). Windows 10 começa na build 10240;
      # lê do registro porque o NSIS 3.0.4 não tem AtLeastWin10 e a versão pela API pode mentir.
      ${If} ${RunningX64}
        SetRegView 64
        ReadRegStr $ponteTmp HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentBuildNumber"
        ${If} $ponteTmp >= 10240
          InitPluginsDir
          ClearErrors
          File /nonfatal "/oname=$PLUGINSDIR\${PONTE_EXE_NOME}" "${PONTE_RUST_EXE}"
          ${If} ${Errors}
          ${OrIfNot} ${FileExists} "$PLUGINSDIR\${PONTE_EXE_NOME}"
            # não deu para extrair (disco cheio, antivírus): nada foi tentado, segue o Electron
            DetailPrint "ponte: instalador Rust não extraído"
          ${Else}
            System::Call 'kernel32::GetCurrentProcessId() i .s'
            Pop $ponteTmp
            ClearErrors
            # o .onInit deixou a pasta do produto como pasta atual; o Rust apaga e renomeia dentro dela
            SetOutPath $PLUGINSDIR
            ExecWait `"$PLUGINSDIR\${PONTE_EXE_NOME}" --ponte --canal ${PONTE_CANAL_RUST} --guarda "${PONTE_GUARDA}" --instalador-electron "$EXEPATH" --pid-nsis $ponteTmp` $ponteCodigo
            ${If} ${Errors}
              # nem abriu (ex.: Windows de 32 bits não roda exe x64): segue, nada a concluir
              DetailPrint "ponte: instalador Rust não abriu"
            ${ElseIf} $ponteCodigo == "0"
              ${If} ${FileExists} "${PONTE_RAIZ}\${PONTE_LANCADOR}"
                # abre como o usuário (sem admin), como o StartApp do electron-builder, e sai
                ${StdUtils.ExecShellAsUser} $ponteTmp "${PONTE_RAIZ}\${PONTE_LANCADOR}" "open" ""
                SetErrorLevel 0
                Quit
              ${Else}
                # o Rust disse "instalado", mas o lançador não está lá: não deixa o terminal sem app
                StrCpy $ponteVolta "1"
              ${EndIf}
            ${ElseIf} $ponteCodigo == "10"
            ${OrIf} $ponteCodigo == "11"
              # não é para este Windows / não tentar mais: atualização Electron normal
            ${Else}
              # 20, 21, 64 ou outro: segue o Electron e o customInstall chama --concluir-volta
              StrCpy $ponteVolta "1"
            ${EndIf}
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !macroend

  !macro ponteConcluir
    ${If} $ponteVolta == "1"
      # Depois de extrair o Electron: o Rust devolve os dados do usuário e fecha a ponte.
      ClearErrors
      SetOutPath $PLUGINSDIR
      ExecWait `"$PLUGINSDIR\${PONTE_EXE_NOME}" --concluir-volta --guarda "${PONTE_GUARDA}"` $ponteCodigo
      ${If} ${Errors}
        DetailPrint "ponte: --concluir-volta nao abriu; a tarefa da ponte refaz no boot"
      ${ElseIf} $ponteCodigo != "0"
        DetailPrint "ponte: --concluir-volta saiu com $ponteCodigo; a tarefa da ponte refaz no boot"
      ${EndIf}
      SetOutPath $INSTDIR
    ${EndIf}
  !macroend
!endif

# Os nomes customInit e customInstall são os que o electron-builder procura.
!macro customInit
  !ifdef PONTE_ATIVA
    !insertmacro ponteInicio
  !endif
!macroend

!macro customInstall
  !ifdef PONTE_ATIVA
    !insertmacro ponteConcluir
  !endif
!macroend
