"use strict";

/**
 * Headless smoke test: launch Electron with the real preload + the same
 * proc:* IPC handlers as main.js, confirm typeof proc.stdout.on === "function"
 * after contextBridge, then exit.
 */
const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { spawn } = require("child_process");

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
      event.sender.send("proc:stdout:" + id, Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk == null ? "" : chunk));
    } catch (_) {}
  };
  const onStderr = (chunk) => {
    try {
      event.sender.send("proc:stderr:" + id, Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk == null ? "" : chunk));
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
ipcMain.on("proc:kill", (event, id, signal) => {
  const child = activeProcs.get(String(id || ""));
  if (!child) { event.returnValue = false; return; }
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
ipcMain.handle("premiere:evalScript", async () => JSON.stringify({ ok: true, message: "smoke stub" }));
ipcMain.handle("ffmpeg:resolve", async () => "ffmpeg");
ipcMain.handle("app:getVersion", async () => "smoke");
ipcMain.handle("app:getRoot", async () => path.join(__dirname, ".."));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  // Minimal page — avoid renderer/app.js auto-init talking to Premiere.
  await win.loadURL("data:text/html,<!doctype html><title>smoke</title><body>ok</body>");

  const result = await win.webContents.executeJavaScript(`
    (function () {
      try {
        if (typeof window.__mazariSmokeSpawn !== "function") {
          return Promise.resolve({ ok: false, error: "__mazariSmokeSpawn missing" });
        }
        var r = window.__mazariSmokeSpawn();
        var nr = window.cepNodeRequire;
        if (typeof nr !== "function") {
          return Promise.resolve({ ok: false, error: "cepNodeRequire missing", smoke: r });
        }
        var proc2 = nr("child_process").spawn("cmd.exe", ["/d", "/s", "/c", "echo mazari"], {
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"]
        });
        var chunkOk = false;
        var gotData = "";
        return new Promise(function (resolve) {
          var done = false;
          function finish(extra) {
            if (done) return;
            done = true;
            try { proc2.kill(); } catch (e) {}
            resolve(Object.assign({
              ok: !!(r.hasStdoutOn && r.hasStderrOn && r.hasOn && r.hasKill &&
                     typeof proc2.stdout.on === "function" &&
                     typeof proc2.stderr.on === "function" &&
                     typeof proc2.on === "function"),
              smoke: r,
              cepSpawnStdoutOn: typeof proc2.stdout.on === "function",
              cepSpawnStderrOn: typeof proc2.stderr.on === "function",
              cepSpawnOn: typeof proc2.on === "function",
              chunkOk: chunkOk,
              gotData: gotData.slice(0, 40)
            }, extra || {}));
          }
          proc2.stdout.on("data", function (c) {
            chunkOk = typeof c === "string" || (c && typeof c.toString === "function");
            gotData += (typeof c === "string" ? c : String(c && c.toString ? c.toString("utf8") : c));
          });
          proc2.on("close", function () { finish(); });
          proc2.on("error", function (err) {
            finish({ ok: false, error: String(err && err.message ? err.message : err) });
          });
          setTimeout(function () { finish({ timedOut: true }); }, 5000);
        });
      } catch (e) {
        return Promise.resolve({ ok: false, error: String(e && e.message ? e.message : e) });
      }
    })()
  `);

  console.log(JSON.stringify(result, null, 2));
  const pass = !!(result && result.ok && result.cepSpawnStdoutOn && result.cepSpawnStderrOn && result.chunkOk);
  try { win.close(); } catch (_) {}
  app.exit(pass ? 0 : 1);
}).catch((err) => {
  console.error(String(err && err.message ? err.message : err));
  app.exit(1);
});
