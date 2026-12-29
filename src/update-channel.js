const fs = require("fs");

const UPDATE_CHANNEL_FILENAME = "update-channel.txt";

const LINE_1_CHANNELS = Object.freeze(["alpha", "beta", "latest"]);
const LINE_2_CHANNELS = Object.freeze(["v2alpha", "v2beta", "v2", "test"]);
const ALL_VALID_CHANNELS = Object.freeze([
  ...LINE_1_CHANNELS,
  ...LINE_2_CHANNELS,
]);

const NOOP_LOGGER = {
  info() {},
  warn() {},
};

function normalizeChannel(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().toLowerCase();
}

/**
 * Infere a linha do instalador ("1.x" ou "2.x") a partir de app.getVersion(),
 * caindo para o canal padrão embutido no build quando a versão não traz major.
 */
function inferLine(appVersion, defaultChannel) {
  if (typeof appVersion === "string") {
    const match = appVersion.trim().match(/^v?(\d+)\./i);
    if (match) {
      const major = Number.parseInt(match[1], 10);
      if (major >= 2) {
        return "2.x";
      }
      if (major === 1) {
        return "1.x";
      }
    }
  }

  const normalizedDefault = normalizeChannel(defaultChannel);
  if (LINE_2_CHANNELS.includes(normalizedDefault)) {
    return "2.x";
  }
  if (LINE_1_CHANNELS.includes(normalizedDefault)) {
    return "1.x";
  }

  return "2.x";
}

function allowedChannelsForLine(line) {
  if (line === "1.x") {
    return LINE_1_CHANNELS;
  }
  return LINE_2_CHANNELS;
}

/**
 * Faz o parse do conteúdo de update-channel.txt:
 * - UTF-8, remove BOM se existir
 * - suporta LF e CRLF
 * - ignora linhas em branco e comentários iniciados por '#'
 * - retorna a primeira linha restante normalizada (.trim().toLowerCase()), ou null se vazio
 */
function parseChannelFileContent(content) {
  if (typeof content !== "string") {
    return null;
  }

  const cleaned = content.replace(/^\uFEFF/, "");
  const lines = cleaned.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    return trimmed.toLowerCase();
  }

  return null;
}

/**
 * Resolve o canal efetivo de atualização sem nunca lançar exceção.
 */
function resolveUpdateChannel({
  filePath,
  defaultChannel,
  appVersion,
  logger = NOOP_LOGGER,
  fsModule = fs,
} = {}) {
  const log = {
    info: typeof logger?.info === "function" ? logger.info.bind(logger) : NOOP_LOGGER.info,
    warn: typeof logger?.warn === "function" ? logger.warn.bind(logger) : NOOP_LOGGER.warn,
  };

  const fallback = normalizeChannel(defaultChannel);
  const line = inferLine(appVersion, fallback);
  const allowed = allowedChannelsForLine(line);

  let rawContent;
  try {
    rawContent = fsModule.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") {
      log.info(`Channel: ${fallback} (padrão do instalador)`);
      return {
        channel: fallback,
        source: "default",
        reason: "not-found",
        line,
      };
    }

    const detail = error && (error.code || error.message) ? error.code || error.message : String(error);
    log.warn(
      `Não foi possível ler ${UPDATE_CHANNEL_FILENAME} (${detail}); usando padrão do instalador: ${fallback}`
    );
    log.info(`Channel: ${fallback} (padrão do instalador)`);
    return {
      channel: fallback,
      source: "default",
      reason: "read-error",
      error: detail,
      line,
    };
  }

  const candidate = parseChannelFileContent(rawContent);
  if (!candidate) {
    log.warn(
      `${UPDATE_CHANNEL_FILENAME} está vazio; usando padrão do instalador: ${fallback}`
    );
    log.info(`Channel: ${fallback} (padrão do instalador)`);
    return {
      channel: fallback,
      source: "default",
      reason: "empty",
      line,
    };
  }

  if (!ALL_VALID_CHANNELS.includes(candidate)) {
    log.warn(
      `Canal inválido em ${UPDATE_CHANNEL_FILENAME}: "${candidate}" (permitidos: ${allowed.join(", ")}); usando padrão do instalador: ${fallback}`
    );
    log.info(`Channel: ${fallback} (padrão do instalador)`);
    return {
      channel: fallback,
      source: "default",
      reason: "invalid",
      requested: candidate,
      line,
    };
  }

  if (!allowed.includes(candidate)) {
    log.warn(
      `Canal "${candidate}" em ${UPDATE_CHANNEL_FILENAME} pertence a outra linha (versão atual: ${appVersion || fallback}, linha ${line}; permitidos: ${allowed.join(", ")}); ignorando e usando padrão do instalador: ${fallback}`
    );
    log.info(`Channel: ${fallback} (padrão do instalador)`);
    return {
      channel: fallback,
      source: "default",
      reason: "cross-line",
      requested: candidate,
      line,
    };
  }

  log.info(
    `Channel: ${candidate} (sobrescrito por ${UPDATE_CHANNEL_FILENAME}; padrão: ${fallback})`
  );
  return {
    channel: candidate,
    source: "file",
    requested: candidate,
    line,
  };
}

module.exports = {
  UPDATE_CHANNEL_FILENAME,
  LINE_1_CHANNELS,
  LINE_2_CHANNELS,
  ALL_VALID_CHANNELS,
  inferLine,
  allowedChannelsForLine,
  parseChannelFileContent,
  resolveUpdateChannel,
};
