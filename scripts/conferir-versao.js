#!/usr/bin/env node
/*
 * Confere o que se troca à mão a cada versão do painel Electron:
 *   - a versão do package.json ("2.0.1-v2alpha");
 *   - a versão do src/update.json, igual à do package.json;
 *   - o autoUpdater.channel do src/main.js, igual ao sufixo da versão ("v2alpha").
 *
 *   node scripts/conferir-versao.js [versão que o electron-builder está montando]
 *
 * O installer.nsh o chama, então um build com um deles errado não termina. Um canal errado no
 * main.js deixa o painel procurando versão no canal dos outros. Da ponte para o canal do Rust quem
 * cuida é o ponte.nsh, com o scripts/instalador-rust.js.
 *
 * Sai com 0 se combinam; senão, com 1 e uma mensagem que começa com [VERSAO_ERRO].
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const CANAIS = {
  "1.x": ["alpha", "beta", "latest"],
  "2.x": ["v2alpha", "v2beta", "v2", "test"],
};

/** O canal que o main.js grava no autoUpdater, ou null se não há exatamente um texto fixo. */
function canalDoMain(fonte) {
  const semComentario = fonte.replace(/^\s*\/\/.*$/gm, "");
  const achados = [...semComentario.matchAll(/autoUpdater\.channel\s*=\s*(["'`])([^"'`]*)\1/g)];
  return achados.length === 1 ? achados[0][2] : null;
}

/** Os erros, em texto. Lista vazia: está tudo certo. */
function conferir({ versao, versaoDoUpdateJson, fonteDoMain, versaoDoBuild }) {
  const partes = /^(\d+)\.\d+\.\d+-([a-z0-9]+)$/.exec(versao || "");
  if (!partes) {
    return [`a versão do package.json (${versao}) não está no formato X.Y.Z-canal`];
  }
  const erros = [];
  const [, major, canal] = partes;
  const linha = Number(major) >= 2 ? "2.x" : "1.x";
  if (!CANAIS[linha].includes(canal)) {
    erros.push(`o canal ${canal} não é da linha ${linha} (${CANAIS[linha].join(", ")})`);
  }
  if (versaoDoBuild && versaoDoBuild !== versao) {
    erros.push(`o build é da versão ${versaoDoBuild}, e o package.json diz ${versao}`);
  }
  if (versaoDoUpdateJson !== versao) {
    erros.push(`o src/update.json diz ${versaoDoUpdateJson}, e o package.json diz ${versao}`);
  }
  const noMain = canalDoMain(fonteDoMain);
  if (noMain === null) {
    erros.push("não achei no src/main.js um (e só um) autoUpdater.channel = '<canal>'");
  } else if (noMain !== canal) {
    erros.push(`o src/main.js usa o canal ${noMain}, e a versão ${versao} é do canal ${canal}`);
  }
  return erros;
}

function lerProjeto(raiz) {
  const ler = (nome) => fs.readFileSync(path.join(raiz, nome), "utf8");
  return {
    versao: JSON.parse(ler("package.json")).version,
    versaoDoUpdateJson: JSON.parse(ler("src/update.json")).version,
    fonteDoMain: ler("src/main.js"),
  };
}

// O console do Windows (cmd, via makensis) estraga acento: a saída vai sem ele.
const semAcento = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

if (require.main === module) {
  let erros;
  let projeto;
  try {
    projeto = lerProjeto(path.resolve(__dirname, ".."));
    erros = conferir({ ...projeto, versaoDoBuild: process.argv[2] });
  } catch (erro) {
    erros = [`não consegui ler o projeto: ${erro.message}`];
  }
  if (erros.length > 0) {
    // stdout: o makensis repassa a saída do filho; o electron-builder a mostra no erro do build.
    console.log(semAcento(`\n[VERSAO_ERRO] ${erros.join("\n[VERSAO_ERRO] ")}\n`));
    process.exit(1);
  }
  console.log(semAcento(`[VERSAO] ${projeto.versao}: package.json, update.json e main.js combinam`));
}

module.exports = { canalDoMain, conferir, lerProjeto };
