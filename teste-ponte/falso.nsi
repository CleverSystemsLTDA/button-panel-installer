# Exe falso para testar a ponte: faz o papel do instalador Rust (ou do lançador).
# Grava a linha de comando em %FAKE_LOG% e sai com o código de %FAKE_CODIGO%.
# Não toca em nada além do arquivo de log. Compilado só pelo teste-ponte\rodar.ps1.
Unicode true
RequestExecutionLevel user
SilentInstall silent

Section
  ReadEnvStr $0 FAKE_LOG
  StrCmp $0 "" +5
    FileOpen $1 $0 a
    FileSeek $1 0 END
    FileWrite $1 "$CMDLINE$\r$\n"
    FileClose $1
  ReadEnvStr $2 FAKE_CODIGO
  IntOp $2 $2 + 0
  SetErrorLevel $2
SectionEnd
