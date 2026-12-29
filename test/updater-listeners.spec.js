const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const {
  createIdempotentLauncher,
  registerUpdaterListeners,
  runUpdateCheck,
} = require("../src/updater-listeners");

function createHarness({ channel = "v2alpha", updatedownloaded = 0 } = {}) {
  const autoUpdater = new EventEmitter();
  autoUpdater.channel = channel;

  const calls = {
    downloadUpdate: 0,
    quitAndInstall: [],
    openApplication: 0,
    startProgressBar: 0,
    closeProgressBar: 0,
    writeJson: [],
    progress: [],
  };

  const logs = { info: [], warn: [], error: [] };
  const logger = {
    info: (m) => logs.info.push(m),
    warn: (m) => logs.warn.push(m),
    error: (...args) => logs.error.push(args),
  };

  let updateJson = {
    version: "2.0.0-v2alpha",
    updatedownloaded,
    lastFirewallUpdate: "2.0.0-v2alpha",
  };

  autoUpdater.downloadUpdate = () => {
    calls.downloadUpdate += 1;
    return Promise.resolve([]);
  };

  autoUpdater.quitAndInstall = (isSilent, isForceRunAfter) => {
    calls.quitAndInstall.push([isSilent, isForceRunAfter]);
  };

  const openApplication = createIdempotentLauncher(() => {
    calls.openApplication += 1;
  }, logger);

  registerUpdaterListeners({
    autoUpdater,
    getUpdateJson: () => updateJson,
    writeJson: (data) => {
      updateJson = { ...data };
      calls.writeJson.push({ ...updateJson });
    },
    openApplication,
    startProgressBar: () => {
      calls.startProgressBar += 1;
    },
    closeProgressBar: () => {
      calls.closeProgressBar += 1;
    },
    onDownloadProgress: (obj) => {
      calls.progress.push(obj.percent);
    },
    logger,
  });

  return {
    autoUpdater,
    calls,
    logs,
    logger,
    openApplication,
    getUpdateJson: () => updateJson,
  };
}

describe("updaterListeners", () => {
  it("opens application when update-available is for another channel (launcher bug fix)", () => {
    const h = createHarness({ channel: "v2alpha", updatedownloaded: 1 });

    h.autoUpdater.emit("update-available", { version: "2.1.0-v2beta" });

    assert.equal(h.calls.downloadUpdate, 0);
    assert.equal(h.calls.startProgressBar, 0);
    assert.equal(h.calls.openApplication, 1);
    assert.equal(h.getUpdateJson().updatedownloaded, 0);
    assert.equal(h.calls.writeJson.length, 1);
    assert.equal(h.logs.warn.length, 1);
    assert.match(h.logs.warn[0], /v2beta/);
    assert.match(h.logs.warn[0], /v2alpha/);
  });

  it("opens application when update-available version has no channel suffix", () => {
    const h = createHarness({ channel: "v2alpha" });

    h.autoUpdater.emit("update-available", { version: "2.1.0" });

    assert.equal(h.calls.downloadUpdate, 0);
    assert.equal(h.calls.openApplication, 1);
    assert.equal(h.logs.warn.length, 1);
  });

  it("downloads update and starts progress bar when update-available matches channel", () => {
    const h = createHarness({ channel: "v2beta" });

    h.autoUpdater.emit("update-available", { version: "2.1.0-v2beta" });

    assert.equal(h.calls.downloadUpdate, 1);
    assert.equal(h.calls.startProgressBar, 1);
    assert.equal(h.calls.openApplication, 0);
  });

  it("closes progress bar and opens application on update-downloaded when updatedownloaded === 0 (hang fix)", () => {
    const h = createHarness({ channel: "v2alpha", updatedownloaded: 0 });

    h.autoUpdater.emit("update-downloaded");

    assert.equal(h.getUpdateJson().updatedownloaded, 1);
    assert.equal(h.calls.writeJson.length, 1);
    assert.equal(h.calls.closeProgressBar, 1);
    assert.equal(h.calls.openApplication, 1);
    assert.equal(h.calls.quitAndInstall.length, 0);
  });

  it("closes progress bar and calls quitAndInstall on update-downloaded when updatedownloaded === 1", () => {
    const h = createHarness({ channel: "v2alpha", updatedownloaded: 1 });

    h.autoUpdater.emit("update-downloaded");

    assert.equal(h.calls.closeProgressBar, 1);
    assert.deepEqual(h.calls.quitAndInstall, [[true, true]]);
    assert.equal(h.calls.openApplication, 0);
  });

  it("resets updatedownloaded and opens application on update-not-available", () => {
    const h = createHarness({ channel: "v2alpha", updatedownloaded: 1 });

    h.autoUpdater.emit("update-not-available");

    assert.equal(h.getUpdateJson().updatedownloaded, 0);
    assert.equal(h.calls.writeJson.length, 1);
    assert.equal(h.calls.openApplication, 1);
  });

  it("opens application only ONCE when checkForUpdatesAndNotify both emits error and rejects", async () => {
    const h = createHarness({ channel: "v2alpha" });
    h.autoUpdater.checkForUpdatesAndNotify = async () => {
      const err = new Error("net::ERR_INTERNET_DISCONNECTED");
      h.autoUpdater.emit("error", err);
      throw err;
    };

    await runUpdateCheck({
      autoUpdater: h.autoUpdater,
      openApplication: h.openApplication,
      closeProgressBar: () => {
        h.calls.closeProgressBar += 1;
      },
      logger: h.logger,
    });

    assert.equal(h.calls.openApplication, 1);
    assert.ok(h.calls.closeProgressBar >= 1);
  });

  it("opens application when checkForUpdatesAndNotify resolves null (unpackaged/dev run)", async () => {
    const h = createHarness({ channel: "v2alpha" });
    h.autoUpdater.checkForUpdatesAndNotify = async () => null;

    await runUpdateCheck({
      autoUpdater: h.autoUpdater,
      openApplication: h.openApplication,
      logger: h.logger,
    });

    assert.equal(h.calls.openApplication, 1);
  });

  it("closes progress bar and opens application once if downloadUpdate rejects", async () => {
    const h = createHarness({ channel: "v2alpha" });
    h.autoUpdater.downloadUpdate = async () => {
      const err = new Error("download failed");
      h.autoUpdater.emit("error", err);
      throw err;
    };

    h.autoUpdater.emit("update-available", { version: "2.1.0-v2alpha" });
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(h.calls.openApplication, 1);
    assert.ok(h.calls.closeProgressBar >= 1);
  });
});
