const NOOP_LOGGER = {
  info() {},
  warn() {},
  error() {},
};

function createIdempotentLauncher(openFn, logger = NOOP_LOGGER) {
  let opened = false;
  return function openOnce() {
    if (opened) {
      logger.info("Sistema ButtonPanel já foi iniciado, ignorando chamada duplicada.");
      return false;
    }
    opened = true;
    openFn();
    return true;
  };
}

function registerUpdaterListeners({
  autoUpdater,
  getUpdateJson,
  writeJson,
  openApplication,
  startProgressBar,
  closeProgressBar,
  onDownloadProgress,
  logger = NOOP_LOGGER,
}) {
  const log = {
    info: typeof logger?.info === "function" ? logger.info.bind(logger) : NOOP_LOGGER.info,
    warn: typeof logger?.warn === "function" ? logger.warn.bind(logger) : NOOP_LOGGER.warn,
    error: typeof logger?.error === "function" ? logger.error.bind(logger) : NOOP_LOGGER.error,
  };

  const resetDownloadedFlagIfNeeded = () => {
    const updateJson = getUpdateJson();
    if (updateJson && updateJson.updatedownloaded === 1) {
      log.info("Alterando para disponível para download");
      updateJson.updatedownloaded = 0;
      writeJson(updateJson);
    }
  };

  autoUpdater.on("update-available", (info) => {
    const version = info && typeof info.version === "string" ? info.version : "";
    const arrVersion = version.split("-");
    const updateChannel = arrVersion[1];

    if (updateChannel === autoUpdater.channel) {
      log.info(`Update disponível: V${version}`);
      startProgressBar();
      try {
        Promise.resolve(autoUpdater.downloadUpdate()).catch((error) => {
          log.error("Erro ao baixar atualização:", error);
          closeProgressBar();
          openApplication();
        });
      } catch (error) {
        log.error("Erro ao iniciar download da atualização:", error);
        closeProgressBar();
        openApplication();
      }
    } else {
      log.warn(
        `Update ignorado: versão ${version || "(desconhecida)"} é do canal "${updateChannel || "nenhum"}", esperado "${autoUpdater.channel}". Abrindo aplicação.`
      );
      resetDownloadedFlagIfNeeded();
      openApplication();
    }
  });

  autoUpdater.on("update-not-available", () => {
    log.info("Update not Available");
    resetDownloadedFlagIfNeeded();
    openApplication();
  });

  autoUpdater.on("update-downloaded", () => {
    const updateJson = getUpdateJson();
    if (updateJson && updateJson.updatedownloaded === 1) {
      log.info("Download concluído... pronto para instalar atualização");
      closeProgressBar();
      autoUpdater.quitAndInstall(true, true);
      return;
    }

    log.info("Alterando para Downloaded");
    if (updateJson) {
      updateJson.updatedownloaded = 1;
      writeJson(updateJson);
    }
    closeProgressBar();
    openApplication();
  });

  autoUpdater.on("download-progress", (progressObj) => {
    if (typeof onDownloadProgress === "function") {
      onDownloadProgress(progressObj);
    }
  });

  autoUpdater.on("error", (message) => {
    log.error("Erro em buscar atualização:", message);
    closeProgressBar();
    openApplication();
  });
}

async function runUpdateCheck({ autoUpdater, openApplication, closeProgressBar, logger = NOOP_LOGGER }) {
  const log = {
    info: typeof logger?.info === "function" ? logger.info.bind(logger) : NOOP_LOGGER.info,
    error: typeof logger?.error === "function" ? logger.error.bind(logger) : NOOP_LOGGER.error,
  };

  try {
    const resultUpdater = await autoUpdater.checkForUpdatesAndNotify();
    if (!resultUpdater) {
      log.info("Verificação de atualização ignorada (app não empacotado). Abrindo aplicação.");
      openApplication();
    }
    return resultUpdater;
  } catch (error) {
    log.error("Erro ao verificar atualizações:", error);
    if (typeof closeProgressBar === "function") {
      closeProgressBar();
    }
    openApplication();
    return null;
  }
}

module.exports = {
  createIdempotentLauncher,
  registerUpdaterListeners,
  runUpdateCheck,
};
