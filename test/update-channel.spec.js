const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  UPDATE_CHANNEL_FILENAME,
  LINE_1_CHANNELS,
  LINE_2_CHANNELS,
  inferLine,
  parseChannelFileContent,
  resolveUpdateChannel,
} = require("../src/update-channel");

function createMemoryLogger() {
  const infos = [];
  const warns = [];
  return {
    infos,
    warns,
    info(msg) {
      infos.push(msg);
    },
    warn(msg) {
      warns.push(msg);
    },
  };
}

function withTempChannelFile(content, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "button-channel-test-"));
  const filePath = path.join(dir, UPDATE_CHANNEL_FILENAME);
  try {
    if (content !== null) {
      fs.writeFileSync(filePath, content, "utf8");
    }
    return fn(filePath, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("parseChannelFileContent", () => {
  it("extracts trimmed lowercase channel from plain text", () => {
    assert.equal(parseChannelFileContent("  V2Beta  \n"), "v2beta");
  });

  it("strips UTF-8 BOM and supports CRLF line endings", () => {
    assert.equal(parseChannelFileContent("\uFEFFv2\r\n"), "v2");
  });

  it("skips blank lines and # comments and returns first valid line", () => {
    const content = [
      "\uFEFF# Canal de atualização da loja",
      "   ",
      "  # outro comentário",
      "  V2BETA  ",
      "v2alpha",
    ].join("\r\n");
    assert.equal(parseChannelFileContent(content), "v2beta");
  });

  it("returns null for empty or comments-only files", () => {
    assert.equal(parseChannelFileContent(""), null);
    assert.equal(parseChannelFileContent("   \r\n\t\n"), null);
    assert.equal(parseChannelFileContent("# apenas comentário\n  # linha 2\n"), null);
  });
});

describe("inferLine", () => {
  it("infers 2.x and 1.x from appVersion", () => {
    assert.equal(inferLine("2.0.0-v2alpha", "latest"), "2.x");
    assert.equal(inferLine("2.1.0-test", "latest"), "2.x");
    assert.equal(inferLine("1.5.3-alpha", "v2alpha"), "1.x");
  });

  it("falls back to defaultChannel when appVersion is missing or invalid", () => {
    assert.equal(inferLine("", "v2beta"), "2.x");
    assert.equal(inferLine(undefined, "test"), "2.x");
    assert.equal(inferLine("dev", "latest"), "1.x");
    assert.equal(inferLine("unknown", "unknown"), "2.x");
  });
});

describe("resolveUpdateChannel", () => {
  it("uses build default silently (info only) when update-channel.txt does not exist", () => {
    withTempChannelFile(null, (filePath) => {
      const logger = createMemoryLogger();
      const result = resolveUpdateChannel({
        filePath,
        defaultChannel: "v2alpha",
        appVersion: "2.0.0-v2alpha",
        logger,
      });

      assert.equal(result.channel, "v2alpha");
      assert.equal(result.source, "default");
      assert.equal(result.reason, "not-found");
      assert.equal(logger.warns.length, 0);
      assert.deepEqual(logger.infos, ["Channel: v2alpha (padrão do instalador)"]);
    });
  });

  it("applies valid same-line override for all 2.x channels", () => {
    for (const ch of LINE_2_CHANNELS) {
      withTempChannelFile(`# override\r\n  ${ch.toUpperCase()} \r\n`, (filePath) => {
        const logger = createMemoryLogger();
        const result = resolveUpdateChannel({
          filePath,
          defaultChannel: "v2alpha",
          appVersion: "2.0.0-v2alpha",
          logger,
        });

        assert.equal(result.channel, ch);
        assert.equal(result.source, "file");
        assert.equal(logger.warns.length, 0);
        assert.deepEqual(logger.infos, [
          `Channel: ${ch} (sobrescrito por update-channel.txt; padrão: v2alpha)`,
        ]);
      });
    }
  });

  it("applies valid same-line override for all 1.x channels", () => {
    for (const ch of LINE_1_CHANNELS) {
      withTempChannelFile(`${ch}\n`, (filePath) => {
        const logger = createMemoryLogger();
        const result = resolveUpdateChannel({
          filePath,
          defaultChannel: "latest",
          appVersion: "1.5.3-latest",
          logger,
        });

        assert.equal(result.channel, ch);
        assert.equal(result.source, "file");
        assert.equal(logger.warns.length, 0);
        assert.deepEqual(logger.infos, [
          `Channel: ${ch} (sobrescrito por update-channel.txt; padrão: latest)`,
        ]);
      });
    }
  });

  it("rejects cross-line override on 2.x (alpha, beta, latest) with warn and falls back", () => {
    for (const ch of LINE_1_CHANNELS) {
      withTempChannelFile(ch, (filePath) => {
        const logger = createMemoryLogger();
        const result = resolveUpdateChannel({
          filePath,
          defaultChannel: "v2alpha",
          appVersion: "2.0.0-v2alpha",
          logger,
        });

        assert.equal(result.channel, "v2alpha");
        assert.equal(result.source, "default");
        assert.equal(result.reason, "cross-line");
        assert.equal(logger.warns.length, 1);
        assert.match(logger.warns[0], /outra linha/i);
        assert.deepEqual(logger.infos, ["Channel: v2alpha (padrão do instalador)"]);
      });
    }
  });

  it("rejects cross-line override on 1.x (v2alpha, v2beta, v2, test) with warn and falls back", () => {
    for (const ch of LINE_2_CHANNELS) {
      withTempChannelFile(ch, (filePath) => {
        const logger = createMemoryLogger();
        const result = resolveUpdateChannel({
          filePath,
          defaultChannel: "latest",
          appVersion: "1.5.3-latest",
          logger,
        });

        assert.equal(result.channel, "latest");
        assert.equal(result.source, "default");
        assert.equal(result.reason, "cross-line");
        assert.equal(logger.warns.length, 1);
        assert.match(logger.warns[0], /outra linha/i);
      });
    }
  });

  it("falls back with warn on empty, comments-only, or unknown channel", () => {
    for (const [content, expectedReason] of [
      ["", "empty"],
      ["# só comentário\r\n   \n", "empty"],
      ["v3alpha", "invalid"],
      ["v2-beta", "invalid"],
      ["producao", "invalid"],
    ]) {
      withTempChannelFile(content, (filePath) => {
        const logger = createMemoryLogger();
        const result = resolveUpdateChannel({
          filePath,
          defaultChannel: "v2alpha",
          appVersion: "2.0.0-v2alpha",
          logger,
        });

        assert.equal(result.channel, "v2alpha");
        assert.equal(result.source, "default");
        assert.equal(result.reason, expectedReason);
        assert.equal(logger.warns.length, 1);
      });
    }
  });

  it("never throws on unreadable file (EACCES / EISDIR) and falls back with warn", () => {
    const logger = createMemoryLogger();
    const fakeFs = {
      readFileSync() {
        const err = new Error("permission denied");
        err.code = "EACCES";
        throw err;
      },
    };

    const result = resolveUpdateChannel({
      filePath: "C:\\buttonpanel\\update-channel.txt",
      defaultChannel: "v2alpha",
      appVersion: "2.0.0-v2alpha",
      logger,
      fsModule: fakeFs,
    });

    assert.equal(result.channel, "v2alpha");
    assert.equal(result.source, "default");
    assert.equal(result.reason, "read-error");
    assert.equal(logger.warns.length, 1);
    assert.match(logger.warns[0], /EACCES/);
  });
});

describe("static regression checks on src/main.js and package.json", () => {
  const repoRoot = path.resolve(__dirname, "..");
  const mainSource = fs.readFileSync(path.join(repoRoot, "src", "main.js"), "utf8");
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  const updateJson = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "src", "update.json"), "utf8")
  );

  it("sets autoUpdater.allowDowngrade = false AFTER the final autoUpdater.channel write", () => {
    const lastChannelIndex = mainSource.lastIndexOf("autoUpdater.channel =");
    const allowDowngradeFalseIndex = mainSource.lastIndexOf(
      "autoUpdater.allowDowngrade = false"
    );

    assert.ok(lastChannelIndex > -1, "expected autoUpdater.channel assignment in src/main.js");
    assert.ok(
      allowDowngradeFalseIndex > lastChannelIndex,
      "autoUpdater.allowDowngrade = false must appear after the final autoUpdater.channel assignment"
    );
    assert.equal(
      mainSource.includes("autoUpdater.allowDowngrade = true"),
      false,
      "autoUpdater.allowDowngrade = true must not be present in src/main.js"
    );
  });

  it("keeps build-time literal default autoUpdater.channel = 'v2alpha' and synced 2.0.0-v2alpha version", () => {
    assert.match(mainSource, /autoUpdater\.channel\s*=\s*['"]v2alpha['"]/);
    assert.equal(pkg.version, "2.0.0-v2alpha");
    assert.equal(updateJson.version, "2.0.0-v2alpha");
  });

  it("excludes test/ from packaged app.asar and does not bundle update-channel.txt", () => {
    assert.deepEqual(pkg.build.files, ["src/**/*"]);
    const extraFilesStr = JSON.stringify(pkg.build.extraFiles);
    assert.equal(extraFilesStr.includes(UPDATE_CHANNEL_FILENAME), false);
    assert.equal(
      fs.existsSync(path.join(repoRoot, "public", UPDATE_CHANNEL_FILENAME)),
      false
    );
  });
});
