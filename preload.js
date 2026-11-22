"use strict";

const { contextBridge, ipcRenderer } = require("electron");
const fs = require("fs");
const path = require("path");

const appRoot = (() => {
  try {
    if (process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, "bin", "ffmpeg.exe"))) {
      return process.resourcesPath;
    }
  } catch (_) {}
  return path.join(__dirname);
})();

/**
 * Plain-object event target that SURVIVES contextBridge.
 * Never use EventEmitter / prototype methods — structured clone strips them.
 */
function createPlainEmitter() {
  var listeners = Object.create(null);

  function on(event, fn) {
    if (typeof fn !== "function") return api;
    var key = String(event);
    if (!listeners[key]) listeners[key] = [];
    listeners[key].push(fn);
    return api;
  }

  function once(event, fn) {
    if (typeof fn !== "function") return api;
    function wrap() {
      off(event, wrap);
      try {
        fn.apply(null, arguments);
      } catch (_) {}
    }
    wrap.__orig = fn;
    return on(event, wrap);
  }

  function off(event, fn) {
    var key = String(event);
    var list = listeners[key];
    if (!list || !list.length) return api;
    if (!fn) {
      listeners[key] = [];
      return api;
    }
    var next = [];
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (f === fn || f.__orig === fn) continue;
      next.push(f);
    }
    listeners[key] = next;
    return api;
  }

  function emit(event) {
    var key = String(event);
    var list = listeners[key] ? listeners[key].slice() : [];
    var args = [];
    for (var i = 1; i < arguments.length; i++) args.push(arguments[i]);
    for (var j = 0; j < list.length; j++) {
      try {
        list[j].apply(null, args);
      } catch (_) {}
    }
    return list.length > 0;
  }

  // Own enumerable function properties — required for contextBridge survival.
  var api = {
    on: on,
    once: once,
    off: off,
    removeListener: off,
    removeAllListeners: function (event) {
      if (event == null) {
        listeners = Object.create(null);
      } else {
        listeners[String(event)] = [];
      }
      return api;
    },
    emit: emit,
    listenerCount: function (event) {
      var list = listeners[String(event)];
      return list ? list.length : 0;
    }
  };
  return api;
}

function toUtf8Chunk(data) {
  // Always hand the renderer a real string so .toString("utf8") never depends on Buffer.prototype.
  if (typeof data === "string") return data;
  if (data == null) return "";
  try {
    if (typeof Buffer !== "undefined" && Buffer.isBuffer && Buffer.isBuffer(data)) {
      return data.toString("utf8");
    }
  } catch (_) {}
  return String(data);
}

var TIMEOUT_PING_MS = 5000;
var TIMEOUT_STANDARD_MS = 120000;
var TIMEOUT_HEAVY_MS = 600000; // 10 min — large multi-track backup restore/delete

function isHeavyScript(script) {
  return /(?:^|[^\w])(?:runAutoCut|runAutoRazor|executeAlternatingSectionPlan|revertAutoCut|discardRevertSnapshot|createRevertSnapshot|sweepOrphanBackups|getSequenceInfo|mazPrepareTrackForRender|mazExportTrackAudioWav|mazRestoreTrackMuteStates|mazCaptureTimelineState|mazRestoreTimelineState|prepareTrackForRender|exportTrackAudioWav|restoreTrackMuteStates)\s*\(/i.test(
    String(script || "")
  );
}

function isPingScript(script) {
  return /^\s*ping\s*\(\s*\)\s*$/i.test(String(script || ""));
}

function inferTimeoutMs(script, requested) {
  if (typeof requested === "number" && requested > 0) {
    // Never shorten a heavy Premiere timeline op below 10 minutes.
    if (isHeavyScript(script) && requested < TIMEOUT_HEAVY_MS) return TIMEOUT_HEAVY_MS;
    // Explicit ping may use 5s (boot only); never shorten non-ping below standard.
    if (!isPingScript(script) && !isHeavyScript(script) && requested < TIMEOUT_STANDARD_MS) {
      return TIMEOUT_STANDARD_MS;
    }
    return requested;
  }
  // requested <= 0 / omitted: infer from script. Ping alone may use 5s.
  if (isPingScript(script)) return TIMEOUT_PING_MS;
  if (isHeavyScript(script)) return TIMEOUT_HEAVY_MS;
  return TIMEOUT_STANDARD_MS;
}

/**
 * premiereBridge.evalScript(fnName, args?)
 * When args is a number it is treated as timeoutMs (legacy).
 */
async function evalScript(fnNameOrExpr, args) {
  var script = "";
  var requestedTimeout = null;

  if (typeof args === "number") {
    script = String(fnNameOrExpr || "");
    requestedTimeout = args;
  } else if (args === undefined || args === null) {
    var s = String(fnNameOrExpr || "");
    script = /\(|\)/.test(s) ? s : (s + "()");
  } else if (typeof args === "string") {
    script = String(fnNameOrExpr) + "(" + args + ")";
  } else {
    var json = JSON.stringify(args);
    script = String(fnNameOrExpr) + "(" + JSON.stringify(json) + ")";
  }

  var timeoutMs = inferTimeoutMs(script, requestedTimeout);
  return ipcRenderer.invoke("premiere:evalScript", { script: script, timeoutMs: timeoutMs });
}

/**
 * Node-compatible ChildProcess proxy as PLAIN object literals.
 * contextBridge strips EventEmitter prototypes — own function props only.
 */
function spawnProxy(cmd, args, opts) {
  var stdout = createPlainEmitter();
  var stderr = createPlainEmitter();
  var child = createPlainEmitter();

  child.stdout = stdout;
  child.stderr = stderr;
  child.stdin = null;
  child.pid = null;
  child.killed = false;
  child.exitCode = null;
  child.signalCode = null;

  var result = ipcRenderer.sendSync(
    "proc:spawn-sync",
    cmd,
    Array.isArray(args) ? args : [],
    opts || {}
  ) || {};
  var id = String(result.id || "");
  child.pid = result.pid || null;

  function onStdout(_e, data) {
    stdout.emit("data", toUtf8Chunk(data));
  }
  function onStderr(_e, data) {
    stderr.emit("data", toUtf8Chunk(data));
  }
  function onError(_e, payload) {
    var message = payload && payload.message ? String(payload.message) : "Process error";
    var err = new Error(message);
    if (payload && payload.code) err.code = payload.code;
    child.emit("error", err);
  }
  function onClose(_e, payload) {
    var code = payload && typeof payload.code === "number" ? payload.code : null;
    var signal = payload && payload.signal ? String(payload.signal) : null;
    child.exitCode = code;
    child.signalCode = signal;
    cleanup();
    child.emit("close", code, signal);
    child.emit("exit", code, signal);
  }

  function cleanup() {
    try { ipcRenderer.removeListener("proc:stdout:" + id, onStdout); } catch (_) {}
    try { ipcRenderer.removeListener("proc:stderr:" + id, onStderr); } catch (_) {}
    try { ipcRenderer.removeListener("proc:error:" + id, onError); } catch (_) {}
    try { ipcRenderer.removeListener("proc:close:" + id, onClose); } catch (_) {}
  }

  if (!result.ok && result.error) {
    child.kill = function () { return false; };
    setTimeout(function () {
      var err = new Error(String(result.error));
      child.emit("error", err);
      child.exitCode = -1;
      child.emit("close", -1, null);
      child.emit("exit", -1, null);
    }, 0);
    return child;
  }

  ipcRenderer.on("proc:stdout:" + id, onStdout);
  ipcRenderer.on("proc:stderr:" + id, onStderr);
  ipcRenderer.on("proc:error:" + id, onError);
  ipcRenderer.on("proc:close:" + id, onClose);

  child.kill = function (signal) {
    child.killed = true;
    try {
      return !!ipcRenderer.sendSync("proc:kill", id, signal || undefined);
    } catch (_) {
      try { ipcRenderer.invoke("proc:kill", id, signal || undefined); } catch (_2) {}
      return false;
    }
  };

  return child;
}

var fsBridge = {
  existsSync: function (filePath) {
    try { return fs.existsSync(String(filePath || "")); } catch (_) { return false; }
  },
  readFileSync: function (filePath, enc) {
    return fs.readFileSync(String(filePath || ""), enc);
  },
  writeFileSync: function (filePath, data, enc) {
    return fs.writeFileSync(String(filePath || ""), data, enc);
  }
};

var pathBridge = {
  join: function () { return path.join.apply(path, arguments); },
  dirname: function (p) { return path.dirname(String(p || "")); },
  basename: function (p, ext) { return path.basename(String(p || ""), ext); },
  isAbsolute: function (p) { return path.isAbsolute(String(p || "")); },
  resolve: function () { return path.resolve.apply(path, arguments); },
  sep: path.sep,
  delimiter: path.delimiter
};

var childProcessBridge = {
  spawn: spawnProxy
};

contextBridge.exposeInMainWorld("premiereBridge", {
  evalScript: evalScript,
  getAppRoot: function () { return appRoot; },
  resolveFfmpeg: function () { return ipcRenderer.invoke("ffmpeg:resolve"); },
  getVersion: function () { return ipcRenderer.invoke("app:getVersion"); },
  loadUiSettings: function () {
    return ipcRenderer.invoke("settings:load");
  },
  saveUiSettings: function (data) {
    return ipcRenderer.invoke("settings:save", data || {});
  },
  allocValidatePaths: function (trackIndex) {
    return ipcRenderer.invoke("temp:allocValidatePaths", trackIndex);
  },
  unlinkTemp: function (filePath) {
    return ipcRenderer.invoke("temp:unlinkQuiet", filePath);
  },
  onProgress: function (cb) {
    var handler = function (_e, data) {
      try { cb(data); } catch (_) {}
    };
    ipcRenderer.on("premiere:progress", handler);
    return function () { ipcRenderer.removeListener("premiere:progress", handler); };
  }
});

// CEP-compatible Node require — plain bridges only (no raw Node EventEmitters).
contextBridge.exposeInMainWorld("cepNodeRequire", function (name) {
  if (name === "fs") return fsBridge;
  if (name === "path") return pathBridge;
  if (name === "child_process") return childProcessBridge;
  if (name === "os") {
    return {
      tmpdir: function () { return require("os").tmpdir(); },
      homedir: function () { return require("os").homedir(); },
      platform: function () { return require("os").platform(); }
    };
  }
  throw new Error("Module not allowed in standalone: " + name);
});

contextBridge.exposeInMainWorld("__mazariAppRoot", appRoot);
contextBridge.exposeInMainWorld("__mazariStandalone", true);

// Smoke helper: confirms spawn bridge shape after contextBridge copy.
contextBridge.exposeInMainWorld("__mazariSmokeSpawn", function () {
  var proc = spawnProxy("cmd.exe", ["/d", "/s", "/c", "echo ok"], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  return {
    hasStdoutOn: !!(proc && proc.stdout && typeof proc.stdout.on === "function"),
    hasStderrOn: !!(proc && proc.stderr && typeof proc.stderr.on === "function"),
    hasOn: !!(proc && typeof proc.on === "function"),
    hasKill: !!(proc && typeof proc.kill === "function"),
    pid: proc ? proc.pid : null
  };
});
