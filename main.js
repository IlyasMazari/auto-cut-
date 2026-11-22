"use strict";

const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const { evalScriptRemote, readProgress, ensureDirs, PROGRESS_FILE } = require("./lib/rpcClient");

let mainWindow = null;
let progressTimer = null;
let lastProgressStamp = 0;
const activeProcs = new Map();
let procSeq = 0;

function nextProcId() {
  procSeq += 1;
  return "p" + String(procSeq) + "-" + Date.now().toString(36);
}

function spawnTracked(event, cmd, args, opts) {
  const id = nextProcId();
  const userOpts = opts && typeof opts === "object" ? opts : {};
  const spawnOpts = {
    windowsHide: true,
    cwd: userOpts.cwd || undefined,
    env: userOpts.env || undefined,
    shell: !!userOpts.shell,
    stdio: ["ignore", "pipe", "pipe"]
  };
  if (userOpts.windowsHide === false) spawnOpts.windowsHide = false;

  let child;
  try {
    child = spawn(String(cmd || ""), Array.isArray(args) ? args.map(String) : [], spawnOpts);
  } catch (err) {
    const message = String(err && err.message ? err.message : err);
    setImmediate(() => {
      try { event.sender.send("proc:error:" + id, { message: message }); } catch (_) {}
      try { event.sender.send("proc:close:" + id, { code: -1, signal: null }); } catch (_) {}
    });
    return { id: id, pid: null, ok: false, error: message };
  }

  activeProcs.set(id, child);

  const onStdout = (chunk) => {
    try {
      event.sender.send(
        "proc:stdout:" + id,
        Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk == null ? "" : chunk)
      );
    } catch (_) {}
  };
  const onStderr = (chunk) => {
    try {
      event.sender.send(
        "proc:stderr:" + id,
        Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk == null ? "" : chunk)
      );
    } catch (_) {}
  };
  const onError = (err) => {
    try {
      event.sender.send("proc:error:" + id, {
        message: String(err && err.message ? err.message : err),
        code: err && err.code ? String(err.code) : undefined
      });
    } catch (_) {}
  };
  const onClose = (code, signal) => {
    activeProcs.delete(id);
    try {
      if (child.stdout) child.stdout.removeListener("data", onStdout);
      if (child.stderr) child.stderr.removeListener("data", onStderr);
      child.removeListener("error", onError);
    } catch (_) {}
    try {
      event.sender.send("proc:close:" + id, {
        code: typeof code === "number" ? code : null,
        signal: signal ? String(signal) : null
      });
    } catch (_) {}
  };

  if (child.stdout) child.stdout.on("data", onStdout);
  if (child.stderr) child.stderr.on("data", onStderr);
  child.on("error", onError);
  child.on("close", onClose);

  return { id: id, pid: child.pid || null, ok: true };
}

function appRoot() {
  return app.isPackaged ? process.resourcesPath : __dirname;
}

function resolveFfmpeg() {
  const cands = [
    path.join(appRoot(), "bin", "ffmpeg.exe"),
    path.join(__dirname, "bin", "ffmpeg.exe"),
    path.join(process.resourcesPath || "", "bin", "ffmpeg.exe")
  ];
  for (let i = 0; i < cands.length; i++) {
    try {
      if (cands[i] && fs.existsSync(cands[i])) return cands[i];
    } catch (_) {}
  }
  return "ffmpeg";
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 720,
    minWidth: 320,
    minHeight: 480,
    backgroundColor: "#1a1d23",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    startProgressWatch();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
    stopProgressWatch();
  });
}

function startProgressWatch() {
  ensureDirs();
  if (progressTimer) clearInterval(progressTimer);
  progressTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const p = readProgress();
    if (!p || typeof p !== "object") return;
    const stamp = Number(p.updatedAt) || 0;
    if (stamp && stamp <= lastProgressStamp) return;
    lastProgressStamp = stamp || Date.now();
    mainWindow.webContents.send("premiere:progress", p);
  }, 200);
}

function stopProgressWatch() {
  if (progressTimer) {
    clearInterval(progressTimer);
    progressTimer = null;
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    ensureDirs();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

ipcMain.handle("premiere:evalScript", async (_e, payload) => {
  payload = payload || {};
  let script = "";
  if (typeof payload === "string") {
    script = payload;
  } else if (payload.script) {
    script = String(payload.script);
  } else if (payload.fnName) {
    const fn = String(payload.fnName);
    const args = payload.args;
    if (args === undefined || args === null) {
      script = fn + "()";
    } else if (typeof args === "string") {
      // Already an ExtendScript argument list fragment, or a JSON string payload
      script = fn + "(" + args + ")";
    } else {
      // Serialize args as a JSON string literal for ES3 host functions that take paramsJson
      const json = JSON.stringify(args);
      script = fn + "(" + JSON.stringify(json) + ")";
    }
  } else {
    throw new Error("premiere:evalScript requires script or fnName");
  }
  const timeoutMs = typeof payload.timeoutMs === "number" ? payload.timeoutMs : 0;
  return evalScriptRemote(script, timeoutMs);
});

ipcMain.handle("app:getRoot", () => appRoot());
ipcMain.handle("app:getVersion", () => app.getVersion());
ipcMain.handle("ffmpeg:resolve", () => resolveFfmpeg());

/** Persistent UI settings — survives full PC reboot (userData + CEP mirror). */
function settingsPaths() {
  const primary = path.join(app.getPath("userData"), "ui-settings.json");
  const cepExt = path.join(
    app.getPath("appData"),
    "Adobe",
    "CEP",
    "extensions",
    "com.mazari.autocut",
    "ui-settings.json"
  );
  return { primary: primary, cepMirror: cepExt };
}

function readJsonFileQuiet(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8");
    if (!raw || !String(raw).trim()) return null;
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (_) {
    return null;
  }
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = filePath + ".tmp";
  const body = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmp, body, "utf8");
  try {
    fs.renameSync(tmp, filePath);
  } catch (_) {
    // Windows: replace if rename fails across volumes / existing file.
    try { fs.writeFileSync(filePath, body, "utf8"); } catch (_2) {}
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_3) {}
  }
  return filePath;
}

ipcMain.handle("settings:load", () => {
  const paths = settingsPaths();
  const fromPrimary = readJsonFileQuiet(paths.primary);
  const fromMirror = readJsonFileQuiet(paths.cepMirror);
  const data = fromPrimary || fromMirror || null;
  return {
    ok: true,
    data: data,
    path: fromPrimary ? paths.primary : (fromMirror ? paths.cepMirror : paths.primary),
    primaryPath: paths.primary,
    cepMirrorPath: paths.cepMirror,
    source: fromPrimary ? "userData" : (fromMirror ? "cepMirror" : "defaults")
  };
});

ipcMain.handle("settings:save", (_e, payload) => {
  const paths = settingsPaths();
  const data = payload && typeof payload === "object" ? payload : {};
  data.version = Number(data.version) || 1;
  data.updatedAt = new Date().toISOString();
  const written = [];
  try {
    writeJsonAtomic(paths.primary, data);
    written.push(paths.primary);
  } catch (e1) {
    return {
      ok: false,
      message: String(e1 && e1.message ? e1.message : e1),
      primaryPath: paths.primary,
      cepMirrorPath: paths.cepMirror
    };
  }
  // Best-effort mirror beside CEP extension so settings survive across Standalone + CEP tree.
  try {
    writeJsonAtomic(paths.cepMirror, data);
    written.push(paths.cepMirror);
  } catch (_) {}
  return {
    ok: true,
    path: paths.primary,
    primaryPath: paths.primary,
    cepMirrorPath: paths.cepMirror,
    written: written
  };
});
ipcMain.handle("temp:allocValidatePaths", (_e, trackIndex) => {
  const id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  const ti = Number(trackIndex);
  const tag = (!isNaN(ti) && ti >= 0) ? ("A" + (ti + 1) + "-") : "";
  const raw = path.join(os.tmpdir(), "mazari_raw_render_" + tag + id + ".wav");
  const mono = path.join(os.tmpdir(), "mazari_mono_" + tag + id + ".wav");
  return { id: id, rawPath: raw, monoPath: mono, tempDir: os.tmpdir() };
});
ipcMain.handle("temp:unlinkQuiet", (_e, filePath) => {
  try {
    if (filePath && fs.existsSync(String(filePath))) {
      fs.unlinkSync(String(filePath));
      return true;
    }
  } catch (_) {}
  return false;
});

// Sync spawn so renderer can attach .stdout/.stderr listeners in the same tick (Node ChildProcess API).
ipcMain.on("proc:spawn-sync", (event, cmd, args, opts) => {
  try {
    event.returnValue = spawnTracked(event, cmd, args, opts);
  } catch (err) {
    event.returnValue = {
      id: nextProcId(),
      pid: null,
      ok: false,
      error: String(err && err.message ? err.message : err)
    };
  }
});

ipcMain.handle("proc:spawn", async (event, cmd, args, opts) => {
  return spawnTracked(event, cmd, args, opts);
});

ipcMain.on("proc:kill", (event, id, signal) => {
  const child = activeProcs.get(String(id || ""));
  if (!child) {
    event.returnValue = false;
    return;
  }
  try {
    child.killed = true;
    child.kill(signal || undefined);
    event.returnValue = true;
  } catch (_) {
    event.returnValue = false;
  }
});

ipcMain.handle("proc:kill", async (_e, id, signal) => {
  const child = activeProcs.get(String(id || ""));
  if (!child) return false;
  try {
    child.killed = true;
    child.kill(signal || undefined);
    return true;
  } catch (_) {
    return false;
  }
});

ipcMain.handle("fs:existsSync", (_e, filePath) => {
  try { return fs.existsSync(String(filePath || "")); } catch (_) { return false; }
});

ipcMain.handle("shell:showItem", async (_e, filePath) => {
  if (filePath && fs.existsSync(filePath)) shell.showItemInFolder(filePath);
});
