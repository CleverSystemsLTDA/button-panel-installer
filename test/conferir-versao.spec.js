const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const { canalDoMain, conferir, lerProjeto } = require("../scripts/conferir-versao");

const RAIZ = path.resolve(__dirname, "..");

function projeto(mudancas = {}) {
  return {
    versao: "2.0.1-v2alpha",
    versaoDoUpdateJson: "2.0.1-v2alpha",
    fonteDoMain: "autoUpdater.channel = 'v2alpha';\nautoUpdater.channel = resolvedChannel.channel;",
    ...mudancas,
  };
}

describe("conferir-versao", () => {
  it("o projeto de verdade combina", () => {
    assert.deepEqual(conferir(lerProjeto(RAIZ)), []);
  });

  it("aceita as duas linhas", () => {
    assert.deepEqual(conferir(projeto()), []);
    for (const canal of ["alpha", "beta", "latest"]) {
      const versao = `1.5.4-${canal}`;
      const fonteDoMain = `autoUpdater.channel = '${canal}';`;
      assert.deepEqual(conferir({ versao, versaoDoUpdateJson: versao, fonteDoMain }), []);
    }
  });

  it("recusa o update.json de outra versão", () => {
    const erros = conferir(projeto({ versaoDoUpdateJson: "2.0.0-v2alpha" }));
    assert.equal(erros.length, 1);
    assert.match(erros[0], /update\.json diz 2\.0\.0-v2alpha/);
  });

  it("recusa o main.js de outro canal", () => {
    const erros = conferir(projeto({ fonteDoMain: "autoUpdater.channel = 'v2beta';" }));
    assert.equal(erros.length, 1);
    assert.match(erros[0], /usa o canal v2beta/);
  });

  it("recusa versão sem canal, canal de outra linha e build de outra versão", () => {
    assert.match(conferir(projeto({ versao: "2.0.1" }))[0], /X\.Y\.Z-canal/);
    const versao = "2.0.1-beta";
    const erros = conferir({ versao, versaoDoUpdateJson: versao, fonteDoMain: "autoUpdater.channel = 'beta';" });
    assert.match(erros[0], /não é da linha 2\.x/);
    assert.match(conferir(projeto({ versaoDoBuild: "2.0.0-v2alpha" }))[0], /o build é da versão/);
  });

  it("lê o canal fixo do main.js e ignora comentário", () => {
    assert.equal(canalDoMain("// autoUpdater.channel = 'latest';\nautoUpdater.channel = \"v2\";"), "v2");
    assert.equal(canalDoMain("autoUpdater.channel = canal;"), null);
    assert.equal(canalDoMain("autoUpdater.channel = 'v2';\nautoUpdater.channel = 'test';"), null);
  });

  it("a linha de comando sai com 0 se combina e com 1 se não", () => {
    const rodar = (versao) =>
      spawnSync(process.execPath, [path.join(RAIZ, "scripts/conferir-versao.js"), versao], { encoding: "utf8" });
    const certo = rodar(lerProjeto(RAIZ).versao);
    assert.equal(certo.status, 0, certo.stdout);
    const errado = rodar("9.9.9-v2");
    assert.equal(errado.status, 1);
    assert.match(errado.stdout, /\[VERSAO_ERRO\] o build e da versao 9\.9\.9-v2/);
  });

  it("o installer.nsh chama a conferência e inclui a ponte, sem customInit próprio", () => {
    const nsh = fs.readFileSync(path.join(RAIZ, "installer.nsh"), "utf8");
    assert.match(nsh, /conferir-versao\.js" "\$\{VERSION\}"' = 0/);
    assert.match(nsh, /!include "\$\{PROJECT_DIR\}\\ponte\.nsh"/);
    assert.doesNotMatch(nsh, /!macro\s+customInit\s/i);
    assert.doesNotMatch(nsh, /!macro\s+customInstall\s/i);
  });
});
