# Faz o papel do lançador do Rust: só deixa um arquivo ao lado de si.
Unicode true
RequestExecutionLevel user
SilentInstall silent

Section
  FileOpen $0 "$EXEDIR\lancou.txt" w
  FileWrite $0 "$CMDLINE$\r$\n"
  FileClose $0
SectionEnd
