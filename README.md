# button-panel-installer

O instalador Electron do painel de botões. Ele também é a **ponte** para o painel em Rust ([`buttonpanel-rs`](https://github.com/CleverSystemsLTDA/buttonpanel-rs)).

## Lançar uma versão

Três coisas se trocam à mão, e têm de combinar:

| Onde | O quê |
|---|---|
| `package.json` | `version`, por exemplo `2.0.1-v2alpha` |
| `src/update.json` | `version`, igual |
| `src/main.js` | `autoUpdater.channel`, igual ao que vem depois do `-` |

O build confere os três ([`scripts/conferir-versao.js`](scripts/conferir-versao.js)) e falha com `[VERSAO_ERRO]` se não combinarem. Para conferir antes:

```powershell
node scripts\conferir-versao.js
```

## A ponte (Electron → Rust)

O instalador Rust vai dentro deste instalador e roda no começo, só em Windows 10 ou mais novo, de 64 bits. Se ele instala o painel novo, o Electron não é instalado. O desenho está em [`docs/instalador.md`](https://github.com/CleverSystemsLTDA/buttonpanel-rs/blob/develop/docs/instalador.md) do `buttonpanel-rs`.

| O instalador Rust sai com | Este instalador faz |
|---|---|
| `0` (instalou) | Abre o `C:\buttonpanel\button-panel.exe` e sai, sem instalar o Electron. Se o exe não está lá, trata como falha |
| `10` (não é para este Windows) ou `11` (não tentar mais) | Instala o Electron, como sempre |
| Nem abriu | Instala o Electron, como sempre |
| Qualquer outro código | Instala o Electron e chama o Rust com `--concluir-volta`, para devolver os dados |

`--sem-ponte` na linha de comando desliga tudo.

### Montar

O canal vem da versão do `package.json`:

| Canal da versão | Instalador Rust que vai dentro |
|---|---|
| `v2alpha`, `v2beta`, `alpha`, `beta` | o `-beta` |
| `v2`, `latest` | o `-latest` |
| `test` | nenhum: sem ponte |

Pegue na release do [`buttonpanel-rs-release`](https://github.com/CleverSystemsLTDA/buttonpanel-rs-release/releases) o `button-panel-instalador-<versão>-<canal>.exe` e o `.exe.sha256`. Ponha os dois, e só eles, na pasta `instalador-rust\`, **sem renomear**. O git ignora essa pasta.

O build falha com `[PONTE_ERRO]` se faltar o arquivo, se o SHA-256 não bater ou se o canal for outro. Ele nunca baixa nada.

**Se o build falhar, apague a pasta `dist\` antes de tentar de novo.** O electron-builder deixa lá um `.exe` com o nome certo e uns 200 KB, que não é um instalador.

Para usar outra pasta, aponte a variável `BUTTON_PANEL_INSTALADOR_RUST_DIR`.

### De onde vem o código

`ponte.nsh`, `scripts\instalador-rust.js` e `teste-ponte\` são cópias da pasta `ponte-nsis\` do [`clever-rs`](https://github.com/CleverSystemsLTDA/clever-rs), da tag que está na primeira linha do `ponte.nsh`. **Não edite aqui:** conserte lá e copie de novo.

## Testes

```powershell
npm test
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File teste-ponte\rodar.ps1 -Produto button-panel
```

O segundo prova cada linha da primeira tabela da ponte, com um instalador de mentira, numa pasta temporária. Não instala nada e não usa `C:\buttonpanel`. Precisa do `node_modules` e do `makensis`, que o electron-builder baixa no primeiro build.

**Não rode o instalador de verdade num PC que tenha o painel.** Quem o prova é a VM.
