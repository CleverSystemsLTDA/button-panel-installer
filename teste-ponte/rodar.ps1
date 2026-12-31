# Teste local da ponte (ponte.nsh + scripts/instalador-rust.js), SEM instalar produto nenhum.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File teste-ponte\rodar.ps1 -Produto s3client
#
# -Produto: s3client ou button-panel. Os canais esperados de cada um estao aqui de proposito, para
# conferir o bloco do topo do ponte.nsh.
#
# O que roda: um instalador MINIMO de teste (ponte-teste.nsi) que usa o ponte.nsh de verdade
# (customInit e customInstall), mas a secao "instalar" so anota ELECTRON_SEGUE num log. O
# "instalador Rust" e um exe falso (falso.nsi) que grava a linha de comando e sai com o codigo
# pedido. Tudo acontece numa pasta temporaria; a "raiz" tambem (nao usa a pasta do produto
# e nao toca em C:\ProgramData). Nao roda o instalador do produto, o app nem o harness.
#
# Precisa do makensis do cache do electron-builder e do node_modules do
# instalador Electron (npm ci --ignore-scripts); fora dele, passe -NodeModules.
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [ValidateSet('s3client', 'button-panel')] [string] $Produto,
    [string] $NodeModules
)
$ErrorActionPreference = 'Stop'

$proj = Split-Path -Parent $PSScriptRoot
if (-not $NodeModules) { $NodeModules = Join-Path $proj 'node_modules' }
$nsisDir = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis\nsis-3.0.4.1'
$makensis = Join-Path $nsisDir 'Bin\makensis.exe'
$templates = Join-Path $NodeModules 'app-builder-lib\templates\nsis'
$plugins = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis\nsis-resources-3.4.1\plugins\x86-unicode'
foreach ($p in @($makensis, $templates, $plugins)) { if (-not (Test-Path $p)) { throw "nao achei: $p" } }
$env:NSISDIR = $nsisDir

$tmp = Join-Path $env:TEMP ("ponte-teste-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $tmp | Out-Null
$raiz = Join-Path $tmp 'raiz'
$log = Join-Path $tmp 'log.txt'
$falhas = 0
$total = 0

# canais com ponte: a versao da release e o --canal que o instalador Rust tem de receber
if ($Produto -eq 's3client') {
    $comPonte = @(
        @{ Nome = 'alpha'; Versao = '2.6.4-alpha'; Rust = 'beta' },
        @{ Nome = 'v3alpha'; Versao = '3.0.1-v3alpha'; Rust = 'beta' },
        @{ Nome = 'v3beta'; Versao = '3.0.1-v3beta'; Rust = 'beta' },
        @{ Nome = 'beta'; Versao = '2.6.4-beta'; Rust = 'beta' },
        @{ Nome = 'latest'; Versao = '2.6.4-latest'; Rust = 'latest' }
    )
    $semPonte = @(
        @{ Nome = 'test'; Versao = '2.6.4-test' },
        @{ Nome = 'v2beta'; Versao = '2.6.4-v2beta' },
        @{ Nome = 'semcanal'; Versao = '2.6.4' }
    )
}
else {
    $comPonte = @(
        @{ Nome = 'v2alpha'; Versao = '2.0.1-v2alpha'; Rust = 'beta' },
        @{ Nome = 'v2beta'; Versao = '2.0.1-v2beta'; Rust = 'beta' },
        @{ Nome = 'v2'; Versao = '2.0.1-v2'; Rust = 'latest' },
        @{ Nome = 'alpha'; Versao = '1.5.4-alpha'; Rust = 'beta' },
        @{ Nome = 'beta'; Versao = '1.5.4-beta'; Rust = 'beta' },
        @{ Nome = 'latest'; Versao = '1.5.4-latest'; Rust = 'latest' }
    )
    $semPonte = @(
        @{ Nome = 'test'; Versao = '2.0.1-test' },
        @{ Nome = 'v3beta'; Versao = '2.0.1-v3beta' },
        @{ Nome = 'semcanal'; Versao = '2.0.1' }
    )
}
$inst = "$Produto-instalador"
$var = $Produto.ToUpper().Replace('-', '_') + '_INSTALADOR_RUST'
function Por-Env([string] $sufixo, [string] $valor) { Set-Item "Env:$var$sufixo" $valor }

function Compilar([string] $nsi, [string] $saida, [string[]] $defs) {
    $argv = @('/V2', "/XOutFile `"$saida`"") + $defs + @($nsi)
    $ErrorActionPreference = "Continue"
    $out = & $makensis @argv 2>&1 | Out-String
    $cod = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    return @{ Codigo = $cod; Saida = $out }
}
function Confere([string] $nome, [bool] $ok, [string] $detalhe) {
    $script:total++
    if ($ok) { Write-Host ("  OK    " + $nome) }
    else { Write-Host ("  FALHA " + $nome + "  -> " + $detalhe) -ForegroundColor Red; $script:falhas++ }
}
function Novo-Instalador-Falso([string] $pasta, [string] $nome) {
    New-Item -ItemType Directory -Path $pasta -Force | Out-Null
    $exe = Join-Path $pasta $nome
    Copy-Item (Join-Path $tmp 'falso.exe') $exe
    $h = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower()
    Set-Content -Path "$exe.sha256" -Value "$h  $nome" -Encoding ascii
    return $exe
}

Write-Host "pasta de teste: $tmp"
$r = Compilar (Join-Path $PSScriptRoot 'falso.nsi') (Join-Path $tmp 'falso.exe') @()
if ($r.Codigo -ne 0) { throw "falso.nsi nao compilou: $($r.Saida)" }
$r = Compilar (Join-Path $PSScriptRoot 'lancador-falso.nsi') (Join-Path $tmp 'lancador.exe') @()
if ($r.Codigo -ne 0) { throw "lancador-falso.nsi nao compilou: $($r.Saida)" }

# ---------------------------------------------------------------- 1. a conferencia do build
Write-Host "`n[1] scripts/instalador-rust.js (o que o build confere)"
$script = Join-Path $proj 'scripts\instalador-rust.js'
$nsh = Join-Path $tmp 'saida.nsh'
function Rodar-Node([string] $canal = 'beta') { & node $script $nsh $Produto $canal 2>&1 | Out-String; $script:codigoNode = $LASTEXITCODE }
function Limpar-Env { foreach ($s in '', '_DIR', '_SHA256') { Remove-Item "Env:$var$s" -ErrorAction SilentlyContinue } }

Limpar-Env; Por-Env '_DIR' (Join-Path $tmp 'nao-existe')
$o = Rodar-Node; Confere 'pasta que nao existe falha com mensagem' ($codigoNode -eq 1 -and $o -match 'PONTE_ERRO') $o

Limpar-Env; $vazia = Join-Path $tmp 'vazia'; New-Item -ItemType Directory $vazia | Out-Null; Por-Env '_DIR' $vazia
$o = Rodar-Node; Confere 'pasta sem exe falha' ($codigoNode -eq 1 -and $o -match 'PONTE_ERRO') $o

Limpar-Env; $d = Join-Path $tmp 'duas'; $null = Novo-Instalador-Falso $d "$inst-1.0.0-beta.exe"; $null = Novo-Instalador-Falso $d "$inst-1.0.1-beta.exe"
Por-Env '_DIR' $d
$o = Rodar-Node; Confere 'dois exes na pasta falha' ($codigoNode -eq 1 -and $o -match 'mais de um') $o

Limpar-Env; $d = Join-Path $tmp 'semhash'; $exe = Novo-Instalador-Falso $d "$inst-1.0.0-beta.exe"; Remove-Item "$exe.sha256"
Por-Env '' $exe
$o = Rodar-Node; Confere 'sem .sha256 falha' ($codigoNode -eq 1 -and $o -match 'falta o arquivo do hash') $o

Limpar-Env; $d = Join-Path $tmp 'hashruim'; $exe = Novo-Instalador-Falso $d "$inst-1.0.0-beta.exe"
Set-Content "$exe.sha256" ("0" * 64 + "  $inst-1.0.0-beta.exe") -Encoding ascii
Por-Env '' $exe
$o = Rodar-Node; Confere 'hash que nao bate falha' ($codigoNode -eq 1 -and $o -match 'SHA-256') $o

Limpar-Env; $d = Join-Path $tmp 'naoexe'; New-Item -ItemType Directory $d | Out-Null
$exe = Join-Path $d "$inst-1.0.0-beta.exe"; Set-Content $exe 'isto nao e um exe' -Encoding ascii
$h = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower(); Set-Content "$exe.sha256" "$h  $inst-1.0.0-beta.exe" -Encoding ascii
Por-Env '' $exe
$o = Rodar-Node; Confere 'arquivo que nao e exe falha' ($codigoNode -eq 1 -and $o -match 'MZ') $o

Limpar-Env; $d = Join-Path $tmp 'certo'; $exe = Novo-Instalador-Falso $d "$inst-9.9.9-beta.exe"
Por-Env '_DIR' $d
$o = Rodar-Node; Confere 'pasta com 1 exe e hash certo passa' ($codigoNode -eq 0 -and (Test-Path $nsh) -and ((Get-Content $nsh -Raw) -match 'PONTE_RUST_EXE')) $o
Remove-Item $nsh -ErrorAction SilentlyContinue
Limpar-Env; Por-Env '' $exe
$o = Rodar-Node; Confere 'caminho pela variavel passa' ($codigoNode -eq 0) $o

# o canal: o do arquivo e o do nome no .sha256 tem de ser o da ponte
$o = Rodar-Node 'latest'; Confere 'instalador beta numa ponte latest falha' ($codigoNode -eq 1 -and $o -match 'canal beta' -and -not (Test-Path $nsh)) $o
Limpar-Env; $d = Join-Path $tmp 'latest-pre'; $exe = Novo-Instalador-Falso $d "$inst-9.9.9-rc.1-latest.exe"; Por-Env '' $exe
$o = Rodar-Node; Confere 'instalador latest numa ponte beta falha' ($codigoNode -eq 1 -and $o -match 'canal latest') $o
$o = Rodar-Node 'latest'; Confere 'versao com pre-versao no nome: o canal e o ultimo pedaco' ($codigoNode -eq 0) $o
Limpar-Env; $d = Join-Path $tmp 'renomeado'; $exe = Novo-Instalador-Falso $d "$inst-9.9.9-latest.exe"
Rename-Item $exe "$inst-9.9.9-beta.exe"; Rename-Item "$exe.sha256" "$inst-9.9.9-beta.exe.sha256"; Por-Env '_DIR' $d
$o = Rodar-Node; Confere 'latest renomeado para beta falha pelo nome no .sha256' ($codigoNode -eq 1 -and $o -match 'canal latest') $o
Limpar-Env; $d = Join-Path $tmp 'sem-canal'; $exe = Novo-Instalador-Falso $d "$inst.exe"; Por-Env '' $exe
$o = Rodar-Node; Confere 'nome sem canal falha' ($codigoNode -eq 1 -and $o -match 'nao diz o canal') $o
Limpar-Env; $d = Join-Path $tmp 'outro-produto'; $exe = Novo-Instalador-Falso $d 'outro-instalador-9.9.9-beta.exe'; Por-Env '' $exe
$o = Rodar-Node; Confere 'instalador de outro produto falha' ($codigoNode -eq 1) $o
Limpar-Env

# ---------------------------------------------------------------- 2. o makensis falha sem o instalador Rust
Write-Host "`n[2] o build (makensis) com o ponte.nsh"
function Defs([string] $versao) {
    return @("/DPROJECT_DIR=$proj", "/DNSIS_TEMPLATES=$templates", "/DPLUGINS=$plugins", "/DPRODUCT_NAME=$Produto", "/DVERSION=$versao", "/DPONTE_RAIZ=$raiz")
}
$nsi = Join-Path $PSScriptRoot 'ponte-teste.nsi'

Por-Env '_DIR' (Join-Path $tmp 'nao-existe')
foreach ($c in $comPonte) {
    $r = Compilar $nsi (Join-Path $tmp 'sem-rust.exe') (Defs $c.Versao)
    Confere "$($c.Versao) sem o instalador Rust: o build FALHA" ($r.Codigo -ne 0 -and $r.Saida -match 'PONTE_ERRO') $r.Saida
}
$d = @(Defs $comPonte[0].Versao | ForEach-Object { $_ -replace '^/DPRODUCT_NAME=.*', '/DPRODUCT_NAME=desconhecido' })
$r = Compilar $nsi (Join-Path $tmp 'desconhecido.exe') $d
Confere 'produto que o ponte.nsh nao conhece: o build FALHA' ($r.Codigo -ne 0 -and $r.Saida -match 'nao conhece o produto') $r.Saida
foreach ($c in $semPonte) {
    $r = Compilar $nsi (Join-Path $tmp "$($c.Nome).exe") (Defs $c.Versao)
    Confere "$($c.Versao) sem o instalador Rust: o build passa (ponte desligada)" ($r.Codigo -eq 0) $r.Saida
}
Limpar-Env

# instaladores de teste com o instalador Rust falso dentro, um por canal com ponte
foreach ($c in 'beta', 'latest') { $null = Novo-Instalador-Falso (Join-Path $tmp "ok-$c") "$inst-9.9.9-$c.exe" }
foreach ($c in $comPonte) {
    Por-Env '_DIR' (Join-Path $tmp "ok-$($c.Rust)")
    $r = Compilar $nsi (Join-Path $tmp "$($c.Nome).exe") (Defs $c.Versao)
    Confere "$($c.Versao) com o instalador Rust: o build passa" ($r.Codigo -eq 0) $r.Saida
}

Limpar-Env
foreach ($c in $comPonte) {
    $outro = if ($c.Rust -eq 'beta') { 'latest' } else { 'beta' }
    Por-Env '_DIR' (Join-Path $tmp "ok-$outro")
    $r = Compilar $nsi (Join-Path $tmp 'trocado.exe') (Defs $c.Versao)
    Confere "$($c.Versao) com o instalador Rust $($outro): o build FALHA" ($r.Codigo -ne 0 -and $r.Saida -match "canal $outro") $r.Saida
}
Limpar-Env

# um "instalador Rust" que o Windows nao consegue abrir (cabecalho certo, corpo cortado)
$bytes = [IO.File]::ReadAllBytes((Join-Path $tmp 'falso.exe'))
$cortado = Join-Path $tmp 'cortado'; New-Item -ItemType Directory $cortado | Out-Null
$ce = Join-Path $cortado "$inst-9.9.9-beta.exe"
[IO.File]::WriteAllBytes($ce, $bytes[0..1023])
$h = (Get-FileHash $ce -Algorithm SHA256).Hash.ToLower(); Set-Content "$ce.sha256" "$h  $inst-9.9.9-beta.exe" -Encoding ascii
Por-Env '' $ce
$r = Compilar $nsi (Join-Path $tmp 'cortado.exe') (Defs ($comPonte | Where-Object { $_.Nome -eq 'beta' }).Versao)
Confere 'exe que nao abre: o build passa (so o teste de execucao o pega)' ($r.Codigo -eq 0) $r.Saida
Limpar-Env

# ---------------------------------------------------------------- 3. cada ramo da decisao
Write-Host "`n[3] a decisao por codigo de saida (executa o instalador de TESTE, nao o do produto)"
$env:FAKE_LOG = $log
function Caso([string] $nome, [string] $exe, [string] $codigo, [bool] $temLancador, [string[]] $args_, [hashtable] $esperado) {
    Remove-Item $log -ErrorAction SilentlyContinue
    if (Test-Path $raiz) { Remove-Item $raiz -Recurse -Force }
    New-Item -ItemType Directory $raiz | Out-Null
    if ($temLancador) { Copy-Item (Join-Path $tmp 'lancador.exe') (Join-Path $raiz "$Produto.exe") }
    $env:FAKE_CODIGO = $codigo
    if ($args_.Count -gt 0) { $p = Start-Process -FilePath $exe -ArgumentList $args_ -Wait -PassThru -WindowStyle Hidden }
    else { $p = Start-Process -FilePath $exe -Wait -PassThru -WindowStyle Hidden }
    $lancou = Join-Path $raiz 'lancou.txt'
    if ($esperado.Lancou) { for ($i = 0; $i -lt 50 -and -not (Test-Path $lancou); $i++) { Start-Sleep -Milliseconds 100 } }
    $linhas = @(); if (Test-Path $log) { $linhas = @(Get-Content $log) }
    $txt = $linhas -join ' | '
    $ponte = @($linhas | Where-Object { $_ -match '--ponte' })
    $concluir = @($linhas | Where-Object { $_ -match '--concluir-volta' })
    $eletron = $linhas -contains 'ELECTRON_SEGUE'
    $ok = $true; $why = @()
    if ($esperado.Ponte -ne ($ponte.Count -eq 1)) { $ok = $false; $why += "chamou --ponte: $($ponte.Count)" }
    if ($esperado.Eletron -ne $eletron) { $ok = $false; $why += "Electron segue: $eletron" }
    if ($esperado.Concluir -ne ($concluir.Count -eq 1)) { $ok = $false; $why += "chamou --concluir-volta: $($concluir.Count)" }
    if ($esperado.Lancou -ne (Test-Path $lancou)) { $ok = $false; $why += "abriu o lancador: $(Test-Path $lancou)" }
    if ($esperado.Fim -ne ($linhas -contains 'FIM')) { $ok = $false; $why += "chegou ao FIM: $($linhas -contains 'FIM')" }
    if ($p.ExitCode -ne 0) { $ok = $false; $why += "codigo de saida do instalador de teste: $($p.ExitCode)" }
    Confere $nome $ok (($why -join '; ') + "  [log: $txt]")
    return $linhas
}
function Esp($ponte, $eletron, $concluir, $lancou, $fim) { return @{ Ponte = $ponte; Eletron = $eletron; Concluir = $concluir; Lancou = $lancou; Fim = $fim } }
$beta = Join-Path $tmp 'beta.exe'

$l = Caso 'codigo 0, lancador la: abre o lancador e SAI sem instalar o Electron' $beta '0' $true @() (Esp $true $false $false $true $false)
$linha = $l | Where-Object { $_ -match '--ponte' } | Select-Object -First 1
Confere 'a linha de comando tem canal, guarda, instalador-electron e pid' ($linha -match ('--ponte --canal beta --guarda "C:\\ProgramData\\' + $Produto + '-ponte" --instalador-electron "[^"]*beta\.exe" --pid-nsis \d+')) $linha
$null = Caso 'codigo 0 mas o lancador nao esta la: trata como falha (Electron + --concluir-volta)' $beta '0' $false @() (Esp $true $true $true $false $true)
$null = Caso 'codigo 10 (nao e para este Windows): Electron normal, sem concluir' $beta '10' $true @() (Esp $true $true $false $false $true)
$null = Caso 'codigo 11 (nao tentar mais): Electron normal, sem concluir' $beta '11' $true @() (Esp $true $true $false $false $true)
$null = Caso 'codigo 20 (falha antes do ponto sem volta): Electron + --concluir-volta' $beta '20' $true @() (Esp $true $true $true $false $true)
$null = Caso 'codigo 21 (falha depois do ponto sem volta): Electron + --concluir-volta' $beta '21' $true @() (Esp $true $true $true $false $true)
$null = Caso 'codigo 64 (erro de uso): Electron + --concluir-volta' $beta '64' $true @() (Esp $true $true $true $false $true)
$null = Caso 'codigo 101 (panic): Electron + --concluir-volta' $beta '101' $true @() (Esp $true $true $true $false $true)
$null = Caso 'codigo 3 (outro): Electron + --concluir-volta' $beta '3' $true @() (Esp $true $true $true $false $true)
$null = Caso '--sem-ponte: nada da ponte roda, so o Electron' $beta '0' $true @('/S', '--sem-ponte') (Esp $false $true $false $false $true)
$null = Caso '/S --updated --force-run (a linha do electron-updater) com codigo 0: abre o lancador e sai' $beta '0' $true @('/S', '--updated', '--force-run') (Esp $true $false $false $true $false)
$null = Caso 'o Windows nao consegue abrir o instalador Rust: Electron normal, sem concluir' (Join-Path $tmp 'cortado.exe') '0' $true @() (Esp $false $true $false $false $true)
$null = Caso 'latest: mesmo comportamento (codigo 21)' (Join-Path $tmp 'latest.exe') '21' $true @() (Esp $true $true $true $false $true)
foreach ($c in $comPonte) {
    $l = Caso "$($c.Versao): a ponte roda" (Join-Path $tmp "$($c.Nome).exe") '0' $true @() (Esp $true $false $false $true $false)
    $linha = $l | Where-Object { $_ -match '--ponte' } | Select-Object -First 1
    Confere "$($c.Versao): o Rust recebe --canal $($c.Rust)" ($linha -match "--ponte --canal $($c.Rust) --guarda") $linha
}
foreach ($c in $semPonte) {
    $null = Caso "$($c.Versao): a ponte nao existe, so o Electron" (Join-Path $tmp "$($c.Nome).exe") '0' $true @() (Esp $false $true $false $false $true)
}

Write-Host ""
if ($falhas -eq 0) { Write-Host "TUDO CERTO ($total de $total)" -ForegroundColor Green; Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue; exit 0 }
else { Write-Host "$falhas FALHA(S) de $total. Pasta de teste mantida: $tmp" -ForegroundColor Red; exit 1 }
