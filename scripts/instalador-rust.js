#!/usr/bin/env node
/*
 * Confere o instalador Rust que a release ponte leva dentro do NSIS e grava o
 * caminho dele num .nsh para o `ponte.nsh` incluir.
 *
 *   node scripts/instalador-rust.js <saida.nsh> <nome> <beta|latest>
 *
 * Copiado do clever-rs (ponte-nsis\), como o `ponte.nsh`, que o chama (`!system`) nos
 * canais com ponte. O <nome> e o canal vêm do bloco do produto, no topo do `ponte.nsh`:
 * aqui não há nome de produto nenhum.
 *
 * Sai com 0 se o arquivo está lá, o SHA-256 bate e o canal dele é o da ponte; senão, com
 * 1 e uma mensagem que começa com [PONTE_ERRO]. NUNCA baixa nada: o arquivo tem de estar
 * no disco.
 *
 * Onde está o arquivo (nesta ordem; <NOME> é o nome em maiúsculas, com _ no lugar de -):
 *   <NOME>_INSTALADOR_RUST      caminho do .exe (absoluto, ou relativo à pasta do projeto)
 *   <NOME>_INSTALADOR_RUST_DIR  pasta com um (só um) <nome>-instalador*.exe
 *                               (padrão: instalador-rust\ na pasta do projeto)
 * O hash vem de:
 *   <NOME>_INSTALADOR_RUST_SHA256  caminho do .sha256 (padrão: <exe>.sha256)
 * Formato do .sha256, o do artefato do CI: "<hash>  <nome do arquivo>".
 *
 * O canal vem do nome do arquivo, <nome>-instalador-<versão>-<canal>.exe, e do nome que está
 * no .sha256: os dois têm de dizer o canal da ponte.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PROJETO = path.resolve(__dirname, '..');

// O console do Windows (cmd, via makensis) estraga acento: a saída vai sem ele.
const semAcento = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function falhar(mensagem) {
  // stdout: o makensis repassa a saída do filho; o electron-builder a mostra no erro do build.
  console.log(semAcento(`\n[PONTE_ERRO] ${mensagem}\n`));
  process.exit(1);
}

function absoluto(caminho) {
  return path.resolve(PROJETO, caminho);
}

const [saida, nome, canal] = process.argv.slice(2);
if (!saida || !/^[a-z][a-z0-9-]*$/.test(nome || '') || !['beta', 'latest'].includes(canal)) {
  falhar('uso: node scripts/instalador-rust.js <saida.nsh> <nome> <beta|latest>');
}
const VARIAVEL = `${nome.toUpperCase().replace(/-/g, '_')}_INSTALADOR_RUST`;
const ARTEFATO = `${nome}-instalador-<versão>-${canal}.exe`;

// Nunca deixa um .nsh velho de um build anterior valer por este.
fs.rmSync(saida, { force: true });

function achar() {
  const exe = process.env[VARIAVEL];
  if (exe) {
    const caminho = absoluto(exe);
    if (!fs.existsSync(caminho)) {
      falhar(`${VARIAVEL} aponta para um arquivo que não existe: ${caminho}`);
    }
    return caminho;
  }
  const pasta = absoluto(process.env[`${VARIAVEL}_DIR`] || 'instalador-rust');
  let nomes = [];
  try {
    nomes = fs.readdirSync(pasta).filter((n) => {
      const m = n.toLowerCase();
      return m.startsWith(`${nome}-instalador`) && m.endsWith('.exe');
    });
  } catch {
    falhar(
      `a release ponte leva o instalador Rust dentro, e a pasta ${pasta} não existe.\n` +
        `  Ponha lá o ${ARTEFATO} e o .exe.sha256 do CI,\n` +
        `  ou aponte ${VARIAVEL} para o .exe (${VARIAVEL}_DIR para outra pasta).\n` +
        '  O build não baixa nada da internet.',
    );
  }
  if (nomes.length === 0) {
    falhar(
      `nenhum ${nome}-instalador*.exe em ${pasta}.\n` +
        `  Ponha lá o ${ARTEFATO} e o .exe.sha256 do CI, ou aponte ${VARIAVEL} para o .exe.\n` +
        '  O build não baixa nada da internet.',
    );
  }
  if (nomes.length > 1) {
    falhar(
      `mais de um instalador Rust em ${pasta}: ${nomes.join(', ')}.\n` +
        `  Deixe só o desta release, ou aponte ${VARIAVEL} para o .exe certo.`,
    );
  }
  return path.join(pasta, nomes[0]);
}

const exe = achar();

// MZ no começo e "PE\0\0" onde o cabeçalho diz: pega um arquivo errado, vazio ou cortado.
{
  const fd = fs.openSync(exe, 'r');
  try {
    const topo = Buffer.alloc(64);
    const lidos = fs.readSync(fd, topo, 0, 64, 0);
    if (lidos < 64 || topo.toString('latin1', 0, 2) !== 'MZ') {
      falhar(`${exe} não é um .exe do Windows (sem o cabeçalho MZ).`);
    }
    const pe = topo.readUInt32LE(0x3c);
    const marca = Buffer.alloc(4);
    if (fs.readSync(fd, marca, 0, 4, pe) < 4 || marca.toString('latin1') !== 'PE\0\0') {
      falhar(`${exe} não é um .exe do Windows (sem o cabeçalho PE).`);
    }
  } finally {
    fs.closeSync(fd);
  }
}

const arquivoHash = process.env[`${VARIAVEL}_SHA256`]
  ? absoluto(process.env[`${VARIAVEL}_SHA256`])
  : `${exe}.sha256`;
if (!fs.existsSync(arquivoHash)) {
  falhar(
    `falta o arquivo do hash: ${arquivoHash}\n` +
      '  O CI publica o .exe.sha256 ao lado do .exe ("<hash>  <nome>"). Sem ele o build não segue.',
  );
}
const linha = fs
  .readFileSync(arquivoHash, 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .find((l) => l !== '');
const m = linha && /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(linha);
if (!m) {
  falhar(`${arquivoHash} não está no formato "<hash sha256>  <nome>".`);
}
const esperado = m[1].toLowerCase();
const nomeNoHash = m[2].trim();

const real = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
if (real !== esperado) {
  falhar(
    `o SHA-256 de ${exe} não bate com o de ${arquivoHash}.\n` +
      `  esperado: ${esperado}\n  do arquivo: ${real}\n` +
      '  O arquivo foi trocado ou veio cortado. Pegue de novo o artefato do CI.',
  );
}

// O canal: uma ponte beta com o instalador latest dentro poria o terminal no canal errado.
for (const [onde, arquivo] of [
  ['o arquivo', path.basename(exe)],
  [`o nome em ${arquivoHash}`, path.basename(nomeNoHash)],
]) {
  const partes = new RegExp(`^${nome}-instalador-\\d.*-([a-z0-9]+)\\.exe$`, 'i').exec(arquivo);
  if (!partes) {
    falhar(`${onde} (${arquivo}) não diz o canal: tem de ser ${ARTEFATO}, como sai do CI.`);
  }
  if (partes[1].toLowerCase() !== canal) {
    falhar(
      `${onde} (${arquivo}) é do canal ${partes[1]}, e esta ponte instala o canal ${canal}.\n` +
        `  Pegue do CI o ${ARTEFATO}.`,
    );
  }
}

const aviso =
  path.basename(nomeNoHash).toLowerCase() !== path.basename(exe).toLowerCase()
    ? `  (aviso: o nome no .sha256 é "${nomeNoHash}", e o arquivo é "${path.basename(exe)}")\n`
    : '';

// No NSIS, "$" abre variável: escapa.
const nsis = (t) => t.replace(/\$/g, '$$$$');
fs.mkdirSync(path.dirname(saida), { recursive: true });
fs.writeFileSync(
  saida,
  `# Gerado por scripts/instalador-rust.js. Nao edite nem versione.\n` +
    `!define PONTE_RUST_EXE "${nsis(exe)}"\n` +
    `!define PONTE_RUST_SHA256 "${real}"\n`,
);

console.log(
  semAcento(
    `[PONTE] instalador Rust: ${exe} (canal ${canal})\n` +
      `[PONTE] sha256 conferido: ${real} (${(fs.statSync(exe).size / 1048576).toFixed(1)} MB)\n` +
      aviso,
  ),
);
