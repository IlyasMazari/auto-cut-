(function () {
  "use strict";
  // Standalone desktop shell — same v1.0-cep-stable UI/engine, Premiere via CEP RPC bridge.
  var bridge = window.premiereBridge;
  var TIMEOUT_PING_MS = 5000;
  var TIMEOUT_STANDARD_MS = 120000;
  var TIMEOUT_HEAVY_MS = 600000; // 10 min for large timeline backup restore/delete
  var cs = {
    evalScript: function (expr, cb) {
      if (!bridge || typeof bridge.evalScript !== "function") {
        if (typeof cb === "function") {
          cb(JSON.stringify({ ok: false, message: "premiereBridge unavailable" }));
        }
        return;
      }
      // Infer tier in preload; pass 0 so bridge applies ping/standard/heavy defaults.
      bridge.evalScript(String(expr || ""), 0).then(function (raw) {
        if (typeof cb === "function") cb(raw);
      }).catch(function (e) {
        if (typeof cb === "function") {
          cb(JSON.stringify({ ok: false, message: String(e && e.message ? e.message : e) }));
        }
      });
    },
    addEventListener: function (name, cb) {
      if (!bridge || typeof bridge.onProgress !== "function") return;
      if (String(name) !== "com.mazari.autocut.progress") return;
      bridge.onProgress(function (data) {
        try { cb({ data: typeof data === "string" ? data : JSON.stringify(data) }); } catch (e) {}
      });
    },
    getSystemPath: function () {
      return String(window.__mazariAppRoot || "");
    }
  };
  var statusEl = document.getElementById("hostStatus");
  var logEl = document.getElementById("log");
  var metaEl = document.getElementById("seqMeta");
  var trackListEl = document.getElementById("trackList");
  var btnRefresh = document.getElementById("btnRefresh");
  var btnAnalyze = document.getElementById("btnAnalyze");
  var btnCut = document.getElementById("btnCut");
  var btnRevert = document.getElementById("btnRevert");
  var btnDone = document.getElementById("btnDone");
  var progressPanel = document.getElementById("progressPanel");
  var progressLabel = document.getElementById("progressLabel");
  var progressPct = document.getElementById("progressPct");
  var progressFill = document.getElementById("progressFill");
  var progressTrack = progressPanel ? progressPanel.querySelector(".progress-track") : null;
  var logSection = document.getElementById("logSection");
  var logPanel = document.getElementById("logPanel");
  var btnToggleLog = document.getElementById("btnToggleLog");
  var logOpen = false;
  var sequenceCache = null, perTrackRanges = {}, cachedFfmpeg = null;
  var rangesFromValidate = false;
  // Raw (pre-margin) silence from Validate — re-baked with live B/A before Cut.
  var perTrackRawRanges = {};
  var appliedMargins = { beforeSec: null, afterSec: null, minSilenceSec: null };
  var inventoryCache = null; // full Stage-1 inventory reused by Validate/Cut
  var activeBackupId = null, revertSnapshot = null;
  // Disk-backed UI settings (Electron userData + CEP mirror) — survives full PC reboot.
  var uiSettings = {
    version: 1,
    globals: {
      minSilenceMs: 350,
      minTalkMs: 200,
      marginBeforeMs: 80,
      marginAfterMs: 80
    },
    tracksBySequence: {}
  };
  var settingsReady = false;
  var settingsSaving = false;
  var settingsSaveTimer = null;
  var settingsLoadQuiet = false;
  // mediaPath -> { size, mtimeMs, info: { streamCount, streams, activeIndexes, ... } }
  var probeCache = typeof Map !== "undefined" ? new Map() : null;
  var mediaStreamCache = {}; // legacy mirror of probeCache.info for remap helpers
  var SPEECH_BAND = "highpass=f=120,lowpass=f=4000";
  var PROGRESS_EVENT = "com.mazari.autocut.progress";
  var currentProgressPct = 0;

  function setProgress(percent, label, state) {
    var pct = Math.round(Number(percent));
    if (isNaN(pct)) pct = 0;
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    currentProgressPct = pct;
    var kind = state || (pct >= 100 ? "done" : (pct > 0 ? "active" : "idle"));
    if (progressLabel && label != null && label !== "") progressLabel.textContent = String(label);
    if (progressPct) progressPct.textContent = pct + "%";
    if (progressFill) progressFill.style.width = pct + "%";
    if (progressTrack) progressTrack.setAttribute("aria-valuenow", String(pct));
    if (progressPanel) {
      progressPanel.className = "progress-panel is-" + kind;
      progressPanel.setAttribute("aria-hidden", kind === "idle" && pct <= 0 ? "true" : "false");
    }
  }

  function parseFfmpegTimeSec(text) {
    if (!text) return null;
    var m = String(text).match(/(?:^|[\s\r\n])out_time_ms=(\d+)/m);
    if (m) {
      var ms = Number(m[1]);
      if (!isNaN(ms) && ms >= 0) return ms / 1000000;
    }
    m = String(text).match(/(?:^|[\s\r\n])out_time(?:_us)?=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/m);
    if (m) return (Number(m[1]) * 3600) + (Number(m[2]) * 60) + Number(m[3]);
    m = String(text).match(/(?:^|[\s\r\n])time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
    if (m) return (Number(m[1]) * 3600) + (Number(m[2]) * 60) + Number(m[3]);
    return null;
  }

  function clipAnalyzeDurationSec(clip) {
    if (!clip) return 0;
    var a = Number(clip.outPointSeconds), b = Number(clip.inPointSeconds);
    if (!isNaN(a) && !isNaN(b) && a > b) return a - b;
    var s = Number(clip.startSeconds), e = Number(clip.endSeconds);
    if (!isNaN(s) && !isNaN(e) && e > s) return e - s;
    return 0;
  }

  function hasActiveBackup() {
    return !!(activeBackupId || (revertSnapshot && (revertSnapshot.backupId || revertSnapshot.backupSequenceId)));
  }

  function clearBackupState() {
    activeBackupId = null;
    revertSnapshot = null;
  }

  function setBackupState(data) {
    revertSnapshot = data || null;
    activeBackupId = data
      ? String(data.backupId || data.backupSequenceId || "")
      : null;
    if (activeBackupId === "") activeBackupId = null;
  }

  function setActionButtons(opts) {
    opts = opts || {};
    if (btnCut) btnCut.disabled = !opts.cut;
    if (btnRevert) {
      btnRevert.disabled = !opts.revert;
      btnRevert.textContent = "Revert (Undo)";
    }
    if (btnDone) {
      btnDone.disabled = !opts.done;
      btnDone.textContent = "Done";
    }
  }

  function scrollLogToBottom() {
    if (!logEl || !logOpen) return;
    try { logEl.scrollTop = logEl.scrollHeight; } catch (eScroll) {}
  }
  function setLogOpen(open, opts) {
    opts = opts || {};
    logOpen = !!open;
    if (logSection) {
      if (logOpen) logSection.classList.remove("is-collapsed");
      else logSection.classList.add("is-collapsed");
      logSection.setAttribute("data-log-open", logOpen ? "true" : "false");
    }
    if (logPanel) {
      if (logOpen) logPanel.removeAttribute("hidden");
      else logPanel.setAttribute("hidden", "hidden");
      logPanel.setAttribute("aria-hidden", logOpen ? "false" : "true");
    }
    if (btnToggleLog) {
      btnToggleLog.setAttribute("aria-expanded", logOpen ? "true" : "false");
      btnToggleLog.textContent = "Log";
      btnToggleLog.title = logOpen ? "Hide the activity log" : "Show the activity log";
    }
    if (logOpen) {
      // Defer scroll so layout expands before measuring height.
      setTimeout(scrollLogToBottom, 0);
    }
  }
  function wireLogToggle() {
    if (!btnToggleLog || btnToggleLog.__mazariLogWired) return;
    btnToggleLog.__mazariLogWired = true;
    btnToggleLog.addEventListener("click", function () {
      setLogOpen(!logOpen);
    });
  }
  function log(msg) {
    if (logEl) {
      logEl.textContent += (logEl.textContent ? "\n" : "") +
        "[" + new Date().toLocaleTimeString() + "] " + msg;
      scrollLogToBottom();
    }
  }
  function setStatus(kind, text) {
    if (!statusEl) return;
    statusEl.className = "status status-" + kind;
    statusEl.textContent = text;
  }

  var audioCtx = null;

  /**
   * Lightweight synthesized notification chime via Web Audio API (no audio files).
   * type: 'success' | 'error'
   */
  function playNotificationSound(type) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      var ctx = audioCtx;
      var start = function () {
        try {
          var now = ctx.currentTime;
          var isError = String(type) === "error";
          var freqs = isError ? [440, 311.13] : [587.33, 880];
          var total = isError ? 0.30 : 0.25;
          var gap = isError ? 0.12 : 0.10;
          var peak = 0.15;
          var i;
          for (i = 0; i < freqs.length; i++) {
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.type = isError ? "triangle" : "sine";
            osc.frequency.setValueAtTime(freqs[i], now);
            var t0 = now + i * gap;
            var t1 = t0 + (total - gap);
            gain.gain.setValueAtTime(0.0001, t0);
            gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, t1);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(t0);
            osc.stop(t1 + 0.02);
          }
        } catch (ePlay) {}
      };
      if (ctx.state === "suspended") {
        var p = ctx.resume();
        if (p && typeof p.then === "function") {
          p.then(start).catch(function () {});
          return;
        }
      }
      start();
    } catch (e) {
      // Never block UI if audio device / AutoplayPolicy fails.
    }
  }

  function esc(v) {
    return String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
      .replace(/\r/g, "\\r").replace(/\n/g, "\\n");
  }
  /**
   * evalScript with optional timeout so Premiere stalls cannot hang the CEP UI forever.
   * timeoutMs <= 0 → no timeout. On timeout, resolves a JSON error payload (does not reject).
   */
  function evalHost(expr, timeoutMs) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = null;
      var ms = typeof timeoutMs === "number" ? timeoutMs : 0;
      function finish(raw) {
        if (done) return;
        done = true;
        if (timer) { clearTimeout(timer); timer = null; }
        resolve(raw);
      }
      if (ms > 0) {
        timer = setTimeout(function () {
          finish(JSON.stringify({
            ok: false,
            message: "EvalScript timeout after " + ms + "ms",
            timeout: true,
            exprPreview: String(expr || "").slice(0, 96)
          }));
        }, ms);
      }
      try {
        if (bridge && typeof bridge.evalScript === "function") {
          // Prefer direct bridge so timeouts can be honored by the RPC layer.
          // ms <= 0 → bridge infers ping/standard/heavy tiers.
          var rpcTimeout = ms > 0 ? ms : 0;
          bridge.evalScript(String(expr || ""), rpcTimeout).then(finish).catch(function (e) {
            finish(JSON.stringify({ ok: false, message: String(e && e.message ? e.message : e) }));
          });
        } else {
          cs.evalScript(expr, finish);
        }
      } catch (e) {
        finish(JSON.stringify({ ok: false, message: String(e && e.message ? e.message : e) }));
      }
    });
  }
  function parseHost(raw) {
    if (raw == null || raw === "" || raw === "undefined") return { ok: false, message: "Empty host response." };
    var t = String(raw);
    if (/^EvalScript error\.?$/i.test(t.trim())) return { ok: false, message: "EvalScript error — host not loaded." };
    try { return JSON.parse(t); } catch (e) { return { ok: false, message: t }; }
  }
  function extRoot() {
    try {
      if (window.__mazariAppRoot) {
        return String(window.__mazariAppRoot).replace(/[\\/]+$/, "").replace(/\\/g, "/");
      }
      return String(cs.getSystemPath() || "").replace(/[\\/]+$/, "").replace(/\\/g, "/");
    } catch (e) { return ""; }
  }
  async function loadHost(timeoutMs) {
    // Host ExtendScript lives in the CEP panel; standalone only needs a live RPC bridge.
    // Default HEAVY (10 min) so Revert/Done/Refresh never die at 120s while Premiere recovers.
    // Boot/init alone may pass TIMEOUT_PING_MS (5s).
    var ms = typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : TIMEOUT_HEAVY_MS;
    var ping = parseHost(await evalHost("ping()", ms));
    if (!ping.ok) {
      throw new Error(ping.message || "Premiere CEP bridge not ready — open Window > Extensions > Mazari AutoCut");
    }
  }
  function nodeRequire() {
    try {
      if (window && typeof window.cepNodeRequire === "function") return window.cepNodeRequire;
      if (window && typeof window.require === "function") return window.require;
      if (typeof require === "function") return require;
    } catch (e) {}
    return null;
  }
  function resolveFfmpeg() {
    if (cachedFfmpeg) return cachedFfmpeg;
    var nr = nodeRequire();
    if (!nr) { cachedFfmpeg = "ffmpeg"; return cachedFfmpeg; }
    var fs = nr("fs"), path = nr("path"), cands = [], root = extRoot(), i;
    if (root) {
      cands.push(path.join(root, "bin", "ffmpeg.exe"));
      cands.push(path.join(root, "bin", "ffmpeg"));
    }
    try { if (typeof __dirname === "string") cands.push(path.join(__dirname, "..", "bin", "ffmpeg.exe")); } catch (e) {}
    for (i = 0; i < cands.length; i++) {
      try {
        if (cands[i] && fs.existsSync(cands[i])) {
          cachedFfmpeg = cands[i]; log("FFmpeg: " + cachedFfmpeg); return cachedFfmpeg;
        }
      } catch (e2) {}
    }
    cachedFfmpeg = "ffmpeg"; log("FFmpeg: PATH fallback"); return cachedFfmpeg;
  }
  function yieldUi(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms || 20); });
  }
  /**
   * Async spawn — mirrors autocut_ref runFfmpeg:
   * windowsHide + explicit stdio pipes, drain stdout/stderr immediately.
   * opts.mode: "astats" extracts RMS samples incrementally (no multi-MB string buffer).
   * opts.timeoutMs: kill hung ffmpeg (default 10 min).
   */
  function runFfmpeg(args, opts) {
    opts = opts || {};
    var nr = nodeRequire();
    if (!nr) return Promise.reject(new Error("Node.js unavailable (need --enable-nodejs)."));
    var bin = resolveFfmpeg(), pathMod = nr("path");
    var spawnOpts = {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    };
    if (bin !== "ffmpeg" && pathMod.isAbsolute(bin)) spawnOpts.cwd = pathMod.dirname(bin);
    var timeoutMs = typeof opts.timeoutMs === "number" ? opts.timeoutMs : 600000;
    var mode = opts.mode || "text";
    var onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    var progressEveryMs = typeof opts.progressEveryMs === "number" ? opts.progressEveryMs : 120;
    var lastProgressAt = 0;

    return new Promise(function (resolve) {
      var child = null, stdout = "", stderr = "", done = false;
      var samples = [], silenceBuf = "", timer = null;
      var rmsRe = /(?:lavfi\.astats\.Overall\.)?RMS_level\s*=\s*([-+0-9.]+|nan|-?inf)/gi;

      function finish(payload) {
        if (done) return;
        done = true;
        if (timer) { clearTimeout(timer); timer = null; }
        resolve(payload);
      }

      function killChild(reason) {
        try { if (child && !child.killed && typeof child.kill === "function") child.kill(); } catch (e) {}
        var err = new Error(reason || "FFmpeg killed");
        err.code = "ETIMEDOUT";
        finish({ err: err, stdout: stdout, stderr: stderr, samples: samples });
      }

      function ingestRms(text) {
        var m, raw, n;
        rmsRe.lastIndex = 0;
        while ((m = rmsRe.exec(text)) !== null) {
          raw = String(m[1]).toLowerCase();
          if (raw === "nan" || raw.indexOf("inf") >= 0) continue;
          n = Number(m[1]);
          if (!isNaN(n) && isFinite(n) && n >= -85) samples.push(n);
        }
      }

      function emitChunkProgress(text) {
        if (!onProgress) return;
        var now = Date.now();
        if (now - lastProgressAt < progressEveryMs) return;
        var tSec = parseFfmpegTimeSec(text);
        if (tSec == null || isNaN(tSec) || tSec < 0) return;
        lastProgressAt = now;
        try { onProgress(tSec); } catch (pe) {}
      }

      function onChunk(chunk, isErr) {
        var text = chunk.toString("utf8");
        if (mode === "astats") {
          // Drain pipe + parse; do NOT retain full astats dump (deadlocks UI/memory).
          ingestRms(text);
          emitChunkProgress(text);
          if (isErr && stderr.length < 8000) stderr += text;
          return;
        }
        if (isErr) {
          stderr += text;
          if (stderr.length > 2000000) stderr = stderr.slice(-1000000);
        } else {
          stdout += text;
          if (stdout.length > 2000000) stdout = stdout.slice(-1000000);
        }
        // Keep a rolling silence parser buffer
        silenceBuf += text;
        if (silenceBuf.length > 500000) silenceBuf = silenceBuf.slice(-250000);
        emitChunkProgress(text);
      }

      try {
        child = nr("child_process").spawn(bin, args, spawnOpts);
      } catch (e) {
        finish({ err: e, stdout: "", stderr: "", samples: [] });
        return;
      }

      // Attach listeners IMMEDIATELY so OS pipe buffers never fill.
      if (child.stdout) child.stdout.on("data", function (c) { onChunk(c, false); });
      if (child.stderr) child.stderr.on("data", function (c) { onChunk(c, true); });

      timer = setTimeout(function () {
        killChild("FFmpeg timed out after " + timeoutMs + "ms");
      }, timeoutMs);

      child.on("error", function (err) {
        finish({ err: err, stdout: stdout, stderr: stderr, samples: samples });
      });
      child.on("close", function (code) {
        var err = (code && code !== 0) ? new Error("FFmpeg exit " + code) : null;
        if (err) err.code = code;
        finish({
          err: err,
          stdout: stdout,
          stderr: stderr || silenceBuf,
          samples: samples,
          exitCode: code
        });
      });
    });
  }
  function buildMappedArgs(mediaPath, streamIndex, filterAf, tail) {
    var args = ["-hide_banner", "-i", mediaPath, "-map", "0:a:" + Number(streamIndex), "-af", filterAf], i;
    for (i = 0; i < (tail || []).length; i++) args.push(tail[i]);
    return args;
  }
  function parseAstats(output) {
    var samples = [], re = /(?:lavfi\.astats\.Overall\.)?RMS_level\s*=\s*([-+0-9.]+|nan|-?inf)/gi, m;
    while ((m = re.exec(String(output || ""))) !== null) {
      var raw = String(m[1]).toLowerCase();
      if (raw === "nan" || raw.indexOf("inf") >= 0) continue;
      var n = Number(m[1]);
      if (!isNaN(n) && isFinite(n) && n >= -85) samples.push(n);
    }
    return samples;
  }
  function percentile(sorted, p) {
    if (!sorted || !sorted.length) return null;
    if (sorted.length === 1) return sorted[0];
    var rank = (Number(p) / 100) * (sorted.length - 1), lo = Math.floor(rank), hi = Math.ceil(rank);
    if (lo === hi) return sorted[lo];
    return sorted[lo] * (1 - (rank - lo)) + sorted[hi] * (rank - lo);
  }
  function computeAdaptiveThreshold(samples, fallbackDb) {
    var fb = Number(fallbackDb); if (isNaN(fb)) fb = -40;
    if (!samples || samples.length < 8) return { ok: false, threshold: fb, noiseFloor: null, speechLevel: null };
    var sorted = samples.slice().sort(function (a, b) { return a - b; });
    var p20 = percentile(sorted, 20), p80 = percentile(sorted, 80), thresh = Math.min(p20 + 5, p80 - 7);
    if (thresh < -48) thresh = -48; if (thresh > -24) thresh = -24;
    return { ok: true, threshold: Math.round(thresh), noiseFloor: Math.round(p20 * 10) / 10, speechLevel: Math.round(p80 * 10) / 10 };
  }
  function parseSilence(output) {
    var ranges = [], lines = String(output).split(/\r?\n/), cur = null, i;
    for (i = 0; i < lines.length; i++) {
      var s = lines[i].match(/silence_start:\s*([0-9.]+)/);
      if (s) { cur = Number(s[1]); continue; }
      var e = lines[i].match(/silence_end:\s*([0-9.]+)/);
      if (e && cur !== null && !isNaN(cur)) {
        var end = Number(e[1]);
        if (!isNaN(end) && end > cur) ranges.push({ start: cur, end: end });
        cur = null;
      }
    }
    return ranges;
  }
  function mapClipSilenceToTimeline(clip, sourceRanges) {
    var mapped = [], clipStart = Number(clip.startSeconds) || 0;
    var inPoint = Number(clip.inPointSeconds) || 0, outPoint = Number(clip.outPointSeconds), i;
    if (isNaN(outPoint)) outPoint = inPoint + Math.max(0, (Number(clip.endSeconds) || 0) - clipStart);
    for (i = 0; i < sourceRanges.length; i++) {
      var seqStart = clipStart + (Math.max(Number(sourceRanges[i].start), inPoint) - inPoint);
      var seqEnd = clipStart + (Math.min(Number(sourceRanges[i].end), outPoint) - inPoint);
      if (seqEnd > seqStart) mapped.push({ start: seqStart, end: seqEnd });
    }
    return mapped;
  }
  function mergeRanges(ranges) {
    if (!ranges.length) return [];
    var sorted = ranges.slice().sort(function (a, b) { return a.start - b.start; });
    var out = [{ start: sorted[0].start, end: sorted[0].end }], i;
    for (i = 1; i < sorted.length; i++) {
      var last = out[out.length - 1], cur = sorted[i];
      if (cur.start <= last.end) { if (cur.end > last.end) last.end = cur.end; }
      else out.push({ start: cur.start, end: cur.end });
    }
    return out;
  }
  function absorbShortTalk(silenceRanges, talkSec) {
    if (!silenceRanges.length || talkSec <= 0) return silenceRanges;
    var silences = mergeRanges(silenceRanges), absorbed = silences.slice(), i;
    for (i = 0; i < silences.length - 1; i++) {
      var g0 = silences[i].end, g1 = silences[i + 1].start;
      if (g1 - g0 > 0 && g1 - g0 < talkSec) absorbed.push({ start: g0, end: g1 });
    }
    return mergeRanges(absorbed);
  }
  function linkedGroup(clip) {
    var parts = [], i, v = (clip && clip.linkedVideoTracks) || [], a = (clip && clip.linkedAudioTracks) || [];
    for (i = 0; i < v.length; i++) parts.push("V" + (Number(v[i]) + 1));
    for (i = 0; i < a.length; i++) parts.push("A" + (Number(a[i]) + 1));
    if (!parts.length && clip) parts.push(clip.trackName || ("A" + (Number(clip.trackIndex) + 1)));
    return parts.join("+");
  }
  function pickClip(clips, trackIndex) {
    var best = null, i;
    for (i = 0; i < clips.length; i++) {
      if (Number(clips[i].trackIndex) !== Number(trackIndex)) continue;
      if (!best || (clips[i].endSeconds - clips[i].startSeconds) > (best.endSeconds - best.startSeconds)) best = clips[i];
    }
    return best;
  }
  function mediaFileStamp(mediaPath) {
    var nr = nodeRequire();
    if (!nr || !mediaPath) return null;
    try {
      var st = nr("fs").statSync(String(mediaPath));
      if (!st) return null;
      var mtimeMs = typeof st.mtimeMs === "number" ? st.mtimeMs : (st.mtime ? Number(new Date(st.mtime).getTime()) : 0);
      return { size: Number(st.size) || 0, mtimeMs: mtimeMs || 0 };
    } catch (e) {
      return null;
    }
  }
  function getProbeCacheEntry(mediaPath) {
    var key = String(mediaPath || "");
    if (!key) return null;
    if (probeCache) {
      var entry = probeCache.get(key);
      if (!entry || !entry.info) return null;
      var stamp = mediaFileStamp(key);
      if (stamp && (entry.size !== stamp.size || entry.mtimeMs !== stamp.mtimeMs)) {
        probeCache.delete(key);
        try { delete mediaStreamCache[key]; } catch (eDel) {}
        return null;
      }
      return entry;
    }
    var legacy = mediaStreamCache[key];
    return legacy ? { info: legacy } : null;
  }
  function setProbeCacheEntry(mediaPath, info) {
    var key = String(mediaPath || "");
    if (!key || !info) return;
    var stamp = mediaFileStamp(key) || { size: 0, mtimeMs: 0 };
    if (probeCache) {
      probeCache.set(key, { size: stamp.size, mtimeMs: stamp.mtimeMs, info: info });
    }
    mediaStreamCache[key] = info;
  }
  function streamCountForPath(mediaPath) {
    var entry = getProbeCacheEntry(mediaPath);
    var info = entry && entry.info ? entry.info : mediaStreamCache[String(mediaPath || "")];
    if (info && info.streamCount > 0) return info.streamCount;
    return 0;
  }
  function trackUi(trackIndex) {
    var en = document.getElementById("en_" + trackIndex);
    var mode = document.getElementById("mode_" + trackIndex);
    var man = document.getElementById("manual_" + trackIndex);
    var streamEl = document.getElementById("stream_" + trackIndex);
    var streamIndex = streamEl ? Number(streamEl.value) : NaN;
    if (isNaN(streamIndex) || streamIndex < 0) streamIndex = 0;
    return {
      enabled: !!(en && en.checked),
      mode: mode ? mode.value : "auto",
      manualDb: man ? Number(man.value) : -40,
      streamIndex: Math.floor(streamIndex)
    };
  }
  function setCount(trackIndex, n) {
    var el = document.getElementById("count_" + trackIndex);
    if (el) el.textContent = String(n);
  }
  function applyStreamToClips(trackIndex, streamIndex, method) {
    var clips = (sequenceCache && sequenceCache.audioClips) || [], i;
    for (i = 0; i < clips.length; i++) {
      if (Number(clips[i].trackIndex) !== Number(trackIndex)) continue;
      clips[i].sourceAudioStreamIndex = Number(streamIndex);
      if (method) clips[i].streamAssignMethod = String(method);
    }
  }
  function buildStreamOptionsHtml(streamCount, selected) {
    var n = Math.max(1, Number(streamCount) || 1), sel = Number(selected), i, html = "";
    if (isNaN(sel) || sel < 0) sel = 0;
    if (sel >= n) n = sel + 1;
    for (i = 0; i < n; i++) {
      html += '<option value="' + i + '"' + (i === sel ? " selected" : "") + ">0:a:" + i + "</option>";
    }
    return html;
  }
  /**
   * Returns conflicting linked groups among currently checked tracks:
   * [{ group, tracks: [ti,...] }, ...]
   */
  function linkedGroupConflicts(enabledIndexes) {
    var clips = (sequenceCache && sequenceCache.audioClips) || [];
    var byGroup = {}, i, out = [];
    for (i = 0; i < enabledIndexes.length; i++) {
      var ti = Number(enabledIndexes[i]);
      var clip = pickClip(clips, ti);
      var g = clip ? linkedGroup(clip) : ("A" + (ti + 1));
      if (!byGroup[g]) byGroup[g] = [];
      byGroup[g].push(ti);
    }
    var gKey;
    for (gKey in byGroup) {
      if (!byGroup.hasOwnProperty(gKey)) continue;
      if (byGroup[gKey].length > 1) {
        out.push({ group: gKey, tracks: byGroup[gKey].slice() });
      }
    }
    return out;
  }

  function renderTracks(data) {
    if (!trackListEl) return;
    trackListEl.innerHTML = "";
    var tracks = (data && data.audioTracks) || [], clips = (data && data.audioClips) || [], i;
    for (i = 0; i < tracks.length; i++) {
      var t = tracks[i], idx = Number(t.index), label = "A" + (idx + 1), clip = pickClip(clips, idx);
      var streamIdx = clip ? Number(clip.sourceAudioStreamIndex) : 0;
      if (isNaN(streamIdx) || streamIdx < 0) streamIdx = 0;
      var streamCount = clip ? streamCountForPath(clip.mediaPath) : 0;
      if (!streamCount) streamCount = Math.max(streamIdx + 1, 2);
      // Never auto-check — track selection is 100% manual.
      // Compact row: A# only (no group/link/stream/path metadata).
      var card = document.createElement("div");
      card.className = "track-card";
      card.innerHTML =
        '<div class="track-card-row">' +
        '<label class="track-id"><input id="en_' + idx + '" type="checkbox" /> <strong>' + label + "</strong></label>" +
        '<label class="track-ctrl">Mode<select id="mode_' + idx +
        '"><option value="auto" selected>Auto</option><option value="manual">Manual</option></select></label>' +
        '<label class="track-ctrl">dB<input id="manual_' + idx + '" type="number" value="-40" step="1" /></label>' +
        '<span class="track-count" id="count_' + idx + '" title="Silence ranges">—</span>' +
        // Stream kept for engine/persistence but hidden from the compact UI.
        '<select id="stream_' + idx + '" class="track-stream-hidden" aria-hidden="true" tabindex="-1">' +
        buildStreamOptionsHtml(streamCount, streamIdx) + "</select>" +
        "</div>";
      trackListEl.appendChild(card);
      (function (trackIndex) {
        var enBox = document.getElementById("en_" + trackIndex);
        if (enBox) {
          enBox.addEventListener("change", function () {
            if (!enBox.checked) {
              clearTrackRange(trackIndex);
            }
            prunePerTrackRangesToEnabled();
            setActionButtons({
              cut: hasAnyRanges(perTrackRanges),
              revert: hasActiveBackup(),
              done: hasActiveBackup()
            });
            schedulePersistUiSettings();
          });
        }
        var sel = document.getElementById("stream_" + trackIndex);
        if (sel) {
          sel.addEventListener("change", function () {
            var v = Number(sel.value);
            if (isNaN(v) || v < 0) v = 0;
            applyStreamToClips(trackIndex, v, "user");
            log("A" + (trackIndex + 1) + " stream override -> 0:a:" + v);
            schedulePersistUiSettings();
          });
        }
        wireTrackPersistHandlers(trackIndex);
      })(idx);
    }
    // Restore per-sequence track prefs after cards exist (enabled/mode/manual/stream).
    restoreTrackPrefsForActiveSequence();
  }
  function renderMeta(data) {
    if (!metaEl) return;
    if (!data) { metaEl.textContent = "No sequence loaded."; return; }
    metaEl.textContent = data.sequenceName + " · fps=" + Number(data.fps || 0).toFixed(3) +
      " · clips=" + ((data.audioClips && data.audioClips.length) || 0);
  }
  function numInput(id, fb) {
    var el = document.getElementById(id), n = el ? Number(el.value) : fb;
    return isNaN(n) ? fb : n;
  }
  /**
   * Probe audio stream layout via ffmpeg -i (info is on stderr; exit code 1 is normal).
   * Dead streams: bitrate <= 8 kb/s OR mean_volume <= -80 dB.
   * Handles modern lines: Stream #0:1[0x2](und): Audio: aac ..., 76 kb/s
   */
  function parseAudioStreamsFromFfmpegInfo(text) {
    var streams = [];
    var re = /Stream\s+#0:(\d+)(?:\[[^\]]+\])?(?:\([^)]+\))?:\s*Audio:\s*([^\r\n]+)/gi;
    var m;
    while ((m = re.exec(String(text || ""))) !== null) {
      var detail = String(m[2] || "");
      var br = detail.match(/(\d+)\s*kb\/s/i);
      var bitrateKbps = br ? Number(br[1]) : null;
      var layout = null;
      var layoutMatch = detail.match(/\b(mono|stereo|(?:[2-9]|[1-9]\d+)\.\d+(?:\.\d+)?)\b/i);
      if (layoutMatch) layout = String(layoutMatch[1]);
      streams.push({
        fileStreamIndex: Number(m[1]),
        audioIndex: streams.length,
        bitrateKbps: bitrateKbps,
        channelLayout: layout,
        meanVolume: null,
        dead: bitrateKbps !== null && !isNaN(bitrateKbps) && bitrateKbps <= 8,
        isDead: bitrateKbps !== null && !isNaN(bitrateKbps) && bitrateKbps <= 8,
        detail: detail
      });
    }
    var i;
    for (i = 0; i < streams.length; i++) streams[i].audioIndex = i;
    return streams;
  }
  function quickVolumeMean(mediaPath, audioIndex) {
    return new Promise(function (resolve) {
      var nr = nodeRequire();
      if (!nr) { resolve(null); return; }
      var bin = resolveFfmpeg();
      // Fast mid-file sample: -ss 15 -t 20 (stderr carries volumedetect)
      var args = [
        "-hide_banner", "-nostats", "-ss", "15", "-t", "20",
        "-i", mediaPath, "-map", "0:a:" + audioIndex,
        "-af", "volumedetect", "-f", "null", "-"
      ];
      var child = null, buf = "", done = false;
      function finish(v) { if (done) return; done = true; resolve(v); }
      try {
        child = nr("child_process").spawn(bin, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      } catch (e) { finish(null); return; }
      if (child.stdout) child.stdout.on("data", function (c) { buf += c.toString("utf8"); });
      if (child.stderr) child.stderr.on("data", function (c) { buf += c.toString("utf8"); });
      child.on("error", function () { finish(null); });
      child.on("close", function () {
        var mm = buf.match(/mean_volume:\s*([-+0-9.]+)\s*dB/i);
        finish(mm ? Number(mm[1]) : null);
      });
      setTimeout(function () {
        try { if (child && !child.killed) child.kill(); } catch (e2) {}
        finish(null);
      }, 60000);
    });
  }
  function probeMediaAudioStreams(mediaPath) {
    var key = String(mediaPath || "");
    if (!key) {
      return Promise.resolve({ streamCount: 0, streams: [], activeIndexes: [] });
    }
    var cachedEntry = getProbeCacheEntry(key);
    if (cachedEntry && cachedEntry.info) {
      return Promise.resolve(cachedEntry.info);
    }
    var nr = nodeRequire();
    if (!nr) {
      var empty = { streamCount: 0, streams: [], activeIndexes: [], error: "Node.js unavailable" };
      setProbeCacheEntry(key, empty);
      return Promise.resolve(empty);
    }
    var bin = resolveFfmpeg();
    return new Promise(function (resolve) {
      var child = null, stdout = "", stderr = "", done = false;
      function finish(info) {
        if (done) return;
        done = true;
        setProbeCacheEntry(key, info);
        resolve(info);
      }
      try {
        // ffmpeg -i with no output exits 1; stream list is on stderr — not a failure.
        child = nr("child_process").spawn(bin, ["-hide_banner", "-i", key], {
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"]
        });
      } catch (e) {
        finish({ streamCount: 0, streams: [], activeIndexes: [], error: String(e) });
        return;
      }
      if (child.stdout) child.stdout.on("data", function (c) { stdout += c.toString("utf8"); });
      if (child.stderr) child.stderr.on("data", function (c) { stderr += c.toString("utf8"); });
      child.on("error", function (err) {
        finish({ streamCount: 0, streams: [], activeIndexes: [], error: String(err && err.message ? err.message : err) });
      });
      child.on("close", function (code) {
        (async function () {
          var combined = String(stderr || "") + "\n" + String(stdout || "");
          var hasStreamLines = /Stream\s+#0:\d+/i.test(combined);
          // Exit code 1 is expected for -i with no output file when streams were printed.
          if (code && code !== 0 && code !== 1 && !hasStreamLines) {
            finish({
              streamCount: 0,
              streams: [],
              activeIndexes: [],
              error: "ffmpeg -i exit " + code,
              exitCode: code
            });
            return;
          }
          var streams = parseAudioStreamsFromFfmpegInfo(combined), i;
          for (i = 0; i < streams.length; i++) {
            if (streams[i].bitrateKbps !== null && streams[i].bitrateKbps <= 8) {
              streams[i].dead = true;
              streams[i].isDead = true;
            }
            // Always run a short volume probe so silent OBS tracks are marked dead.
            var mean = await quickVolumeMean(key, streams[i].audioIndex);
            streams[i].meanVolume = mean;
            if (mean !== null && !isNaN(mean) && mean <= -80) {
              streams[i].dead = true;
              streams[i].isDead = true;
            }
          }
          var active = [];
          for (i = 0; i < streams.length; i++) {
            if (!streams[i].dead && !streams[i].isDead) active.push(streams[i].audioIndex);
          }
          if (!active.length) {
            for (i = 0; i < streams.length; i++) active.push(streams[i].audioIndex);
          }
          finish({
            streamCount: streams.length,
            streams: streams,
            activeIndexes: active,
            exitCode: code,
            fromStderr: !!(stderr && /Stream\s+#0:\d+/i.test(stderr))
          });
        })().catch(function (e2) {
          finish({ streamCount: 0, streams: [], activeIndexes: [], error: String(e2) });
        });
      });
    });
  }
  function remapClipsSkippingDeadStreams(data, probeByPath) {
    var clips = (data && data.audioClips) || [];
    if (!clips.length) return;
    var byPath = {}, i, j, path;
    for (i = 0; i < clips.length; i++) {
      path = String(clips[i].mediaPath || "");
      if (!path) continue;
      if (!byPath[path]) byPath[path] = [];
      byPath[path].push(i);
    }
    for (path in byPath) {
      if (!byPath.hasOwnProperty(path)) continue;
      var cachedProbe = getProbeCacheEntry(path);
      var probe = probeByPath[path] || (cachedProbe && cachedProbe.info) || mediaStreamCache[path];
      var active = (probe && probe.activeIndexes && probe.activeIndexes.length)
        ? probe.activeIndexes.slice()
        : null;
      var idxs = byPath[path];
      // Union-find overlap clusters (same as host)
      var parent = [];
      for (i = 0; i < idxs.length; i++) parent[i] = i;
      function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
      function unite(a, b) { parent[find(a)] = find(b); }
      for (i = 0; i < idxs.length; i++) {
        for (j = i + 1; j < idxs.length; j++) {
          var A = clips[idxs[i]], B = clips[idxs[j]];
          if (A.startSeconds < (B.endSeconds + 0.25) && B.startSeconds < (A.endSeconds + 0.25)) unite(i, j);
        }
      }
      var clusters = {};
      for (i = 0; i < idxs.length; i++) {
        var root = find(i);
        if (!clusters[root]) clusters[root] = [];
        clusters[root].push(idxs[i]);
      }
      var ck;
      for (ck in clusters) {
        if (!clusters.hasOwnProperty(ck)) continue;
        var members = clusters[ck], trackSet = {}, tOrder = [], t;
        for (i = 0; i < members.length; i++) trackSet[clips[members[i]].trackIndex] = true;
        for (t in trackSet) if (trackSet.hasOwnProperty(t)) tOrder.push(Number(t));
        tOrder.sort(function (a, b) { return a - b; });
        for (i = 0; i < members.length; i++) {
          var clip = clips[members[i]];
          var method = String(clip.streamAssignMethod || "");
          // User dropdown override always wins
          if (method === "user") continue;
          var rank = tOrder.indexOf(Number(clip.trackIndex));
          if (rank < 0) rank = 0;
          // FFmpeg active-rank (skip dead OBS tracks) beats blind track-order / stale probe
          if (active && active.length && probe && probe.streamCount > 0) {
            clip.sourceAudioStreamIndex = active[Math.min(rank, active.length - 1)];
            clip.streamAssignMethod = "active-rank";
            continue;
          }
          var probed = Number(clip.probedStreamIndex);
          if (!isNaN(probed) && probed >= 0) {
            clip.sourceAudioStreamIndex = Math.floor(probed);
            clip.streamAssignMethod = "premiere-probe";
            continue;
          }
          clip.sourceAudioStreamIndex = rank;
          clip.streamAssignMethod = "track-order";
        }
      }
    }
  }
  function logStreamMapping(data) {
    var clips = (data && data.audioClips) || [];
    if (!clips.length) return;
    var byTrack = {}, i;
    for (i = 0; i < clips.length; i++) {
      var t = Number(clips[i].trackIndex);
      if (isNaN(t)) continue;
      if (byTrack[t] === undefined) {
        byTrack[t] = clips[i];
      }
    }
    var keys = Object.keys(byTrack).map(Number).sort(function (a, b) { return a - b; });
    for (i = 0; i < keys.length; i++) {
      var c = byTrack[keys[i]];
      var s = Number(c.sourceAudioStreamIndex); if (isNaN(s) || s < 0) s = 0;
      var sc = streamCountForPath(c.mediaPath);
      var method = c.streamAssignMethod ? (" · " + c.streamAssignMethod) : "";
      log("A" + (keys[i] + 1) + " -> 0:a:" + s +
        (sc ? " (of " + sc + " streams)" : "") + method +
        (c.mediaPath ? " · " + c.mediaPath : ""));
    }
  }
  async function enrichSequenceStreams(data) {
    var clips = (data && data.audioClips) || [];
    var paths = {}, pathList = [], i, path, probeByPath = {};
    // Keep probeCache across refresh/revert — invalidate only when size/mtime changes.
    for (i = 0; i < clips.length; i++) {
      path = String(clips[i].mediaPath || "");
      if (path && !paths[path]) {
        paths[path] = true;
        pathList.push(path);
      }
    }
    var total = pathList.length || 1;
    if (!pathList.length) {
      setProgress(85, "Probing audio streams (0/0)...", "active");
    }
    for (i = 0; i < pathList.length; i++) {
      path = pathList[i];
      setProgress(
        Math.floor(25 + (i / total) * 60),
        "Probing audio streams (" + i + "/" + total + ")...",
        "active"
      );
      var hadCache = !!getProbeCacheEntry(path);
      if (hadCache) log("Probe cache hit: " + path);
      else log("Probing media streams: " + path);
      var info = await probeMediaAudioStreams(path);
      probeByPath[path] = info;
      if (info.error && !info.streamCount) {
        log("  probe error: " + info.error);
      }
      var parts = [], si;
      for (si = 0; si < (info.streams || []).length; si++) {
        var st = info.streams[si];
        var volTxt = (st.meanVolume != null && !isNaN(st.meanVolume))
          ? (Math.round(st.meanVolume * 10) / 10) + "dB"
          : "n/a";
        var bitTxt = (st.bitrateKbps != null) ? (st.bitrateKbps + "kb/s") : "";
        parts.push(
          "0:a:" + st.audioIndex + " (" + volTxt +
          (bitTxt ? ", " + bitTxt : "") +
          ((st.dead || st.isDead) ? ", dead" : "") + ")"
        );
      }
      var probeMsg = (hadCache ? "Cached " : "Probed ") + info.streamCount + " audio streams" +
        (parts.length ? (": " + parts.join(", ")) : "");
      if (info.activeIndexes && info.activeIndexes.length >= 2) {
        probeMsg += " -> A5→0:a:" + info.activeIndexes[0] +
          ", A6→0:a:" + info.activeIndexes[Math.min(1, info.activeIndexes.length - 1)];
      }
      log(probeMsg);
      setProgress(
        Math.floor(25 + ((i + 1) / total) * 60),
        "Probing audio streams (" + (i + 1) + "/" + total + ")...",
        "active"
      );
      await yieldUi(10);
    }
    remapClipsSkippingDeadStreams(data, probeByPath);
    data.mediaStreamProbes = probeByPath;
  }
  async function runAstats(mediaPath, streamIndex, onProgress) {
    var af = SPEECH_BAND + ",astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-";
    var res = await runFfmpeg(
      buildMappedArgs(mediaPath, streamIndex, af, ["-f", "null", "-"]),
      { mode: "astats", timeoutMs: 600000, onProgress: onProgress }
    );
    if (res.err && (res.err.code === "ENOENT" || /not found/i.test(String(res.err.message || "")))) {
      throw new Error("ffmpeg.exe not found in bin/.");
    }
    var samples = (res.samples && res.samples.length) ? res.samples : parseAstats((res.stderr || "") + "\n" + (res.stdout || ""));
    if (res.err && !samples.length) {
      throw new Error("astats failed on 0:a:" + streamIndex + ": " + (res.err.message || res.err));
    }
    return samples;
  }
  async function runSilenceDetect(mediaPath, streamIndex, threshDb, minSilenceSec, onProgress) {
    var af = SPEECH_BAND + ",silencedetect=noise=" + threshDb + "dB:d=" + minSilenceSec;
    var res = await runFfmpeg(
      buildMappedArgs(mediaPath, streamIndex, af, ["-progress", "pipe:1", "-nostats", "-f", "null", "-"]),
      { mode: "silence", timeoutMs: 600000, onProgress: onProgress }
    );
    if (res.err && (res.err.code === "ENOENT" || /not found/i.test(String(res.err.message || "")))) {
      throw new Error("ffmpeg.exe not found in bin/.");
    }
    var out = (res.stderr || "") + "\n" + (res.stdout || "");
    if (!/silence_(start|end)/.test(out) && res.err) {
      throw new Error("silencedetect failed on 0:a:" + streamIndex + ": " + (res.err.message || res.err));
    }
    return parseSilence(out);
  }
  function sequenceFps() {
    var data = inventoryCache || sequenceCache || {};
    var fps = Number(data.frameRate || data.fps || data.videoFrameRate);
    return (!isNaN(fps) && fps > 0) ? fps : 0;
  }
  /**
   * Directional frame snap for silence delete windows:
   * start→floor (tighten after-speech keep), end→ceil (tighten before-speech keep).
   * Prevents Math.round razor drift from growing Margin Before into ~extra frames.
   */
  function snapSilenceWindow(startSec, endSec, fps) {
    var s = Number(startSec), e = Number(endSec), f = Number(fps);
    if (isNaN(s) || isNaN(e)) return { start: startSec, end: endSec };
    if (isNaN(f) || f <= 0) return { start: s, end: e };
    var s2 = Math.floor(s * f + 1e-9) / f;
    var e2 = Math.ceil(e * f - 1e-9) / f;
    if (e2 > s2) return { start: s2, end: e2 };
    return { start: Math.round(s * f) / f, end: Math.round(e * f) / f };
  }
  function applyMarginsToSilence(raw, mb, ma, seqDur, minS, fps) {
    var prepared = [], i, snapped;
    if (!raw || !raw.length) return prepared;
    if (fps == null || fps === undefined) fps = sequenceFps();
    for (i = 0; i < raw.length; i++) {
      if (!raw[i]) continue;
      // A = padding after speech (shrink silence start); B = padding before speech (shrink silence end).
      var s = Number(raw[i].start) + ma;
      var e = Number(raw[i].end) - mb;
      if (isNaN(s) || isNaN(e)) continue;
      if (s < 0) s = 0;
      if (seqDur > 0 && e > seqDur) e = seqDur;
      if (!(e > s)) continue;
      snapped = snapSilenceWindow(s, e, fps);
      s = snapped.start;
      e = snapped.end;
      if (s < 0) s = 0;
      if (seqDur > 0 && e > seqDur) e = seqDur;
      if (e > s) prepared.push({ start: s, end: e });
    }
    prepared = mergeRanges(prepared);
    var out = [];
    for (i = 0; i < prepared.length; i++) {
      if ((prepared[i].end - prepared[i].start) >= minS) out.push(prepared[i]);
    }
    return out;
  }
  function logMarginBakeDiagnostics(label, rawArr, bakedArr, mb, ma, fps) {
    var raw0 = rawArr && rawArr[0], baked0 = bakedArr && bakedArr[0];
    if (!raw0 || !baked0) return;
    var f = Number(fps) || sequenceFps() || 25;
    var frameDur = 1 / f;
    var keepB = Number(raw0.end) - Number(baked0.end);
    var keepA = Number(baked0.start) - Number(raw0.start);
    log((label ? (label + " ") : "") + "marginDiag · raw=[" +
      Number(raw0.start).toFixed(4) + "," + Number(raw0.end).toFixed(4) +
      "] cut=[" + Number(baked0.start).toFixed(4) + "," + Number(baked0.end).toFixed(4) +
      "] · keepBefore=" + keepB.toFixed(4) + "s (" + (keepB / frameDur).toFixed(2) +
      "fr) vs B=" + Number(mb).toFixed(4) + "s (" + (Number(mb) / frameDur).toFixed(2) +
      "fr) · keepAfter=" + keepA.toFixed(4) + "s (" + (keepA / frameDur).toFixed(2) +
      "fr) vs A=" + Number(ma).toFixed(4) + "s · fps=" + f.toFixed(3));
  }
  function cloneRanges(arr) {
    var out = [], i, s, e;
    for (i = 0; i < (arr || []).length; i++) {
      if (!arr[i]) continue;
      s = Number(arr[i].start);
      e = Number(arr[i].end);
      if (isNaN(s) || isNaN(e) || !(e > s)) continue;
      out.push({ start: s, end: e });
    }
    return out;
  }
  function readLiveMargins() {
    return {
      beforeSec: Math.max(0, numInput("marginBeforeMs", 80) / 1000),
      afterSec: Math.max(0, numInput("marginAfterMs", 80) / 1000),
      minSilenceSec: Math.max(0.05, numInput("minSilenceMs", 350) / 1000)
    };
  }
  function formatRangeSample(ranges, limit) {
    var n = (typeof limit === "number" && limit > 0) ? limit : 3;
    return ((ranges || []).slice(0, n).map(function (r) {
      return "[" + Number(r.start).toFixed(3) + "," + Number(r.end).toFixed(3) + "]";
    }).join(", ") || "(none)");
  }
  /**
   * Re-bake perTrackRanges from Validate raw silence using LIVE margin B/A settings.
   * Call after Validate, when margin inputs change, and immediately before Cut so
   * post-Validate settings edits update exact cut boundaries (no stale bake).
   */
  function rebuildPerTrackRangesFromLiveMargins(opts) {
    opts = opts || {};
    var quiet = !!opts.quiet;
    var m = readLiveMargins();
    var seqDur = Number((inventoryCache || sequenceCache || {}).durationSeconds) || 0;
    var fps = sequenceFps();
    var next = {}, k, raw, margined, total = 0, rawTotal = 0, loggedDiag = false;
    for (k in perTrackRawRanges) {
      if (!perTrackRawRanges.hasOwnProperty(k)) continue;
      raw = perTrackRawRanges[k] || [];
      rawTotal += raw.length;
      margined = applyMarginsToSilence(raw, m.beforeSec, m.afterSec, seqDur, m.minSilenceSec, fps);
      next[k] = margined;
      total += margined.length;
      setCount(Number(k), margined.length);
      if (!quiet && !loggedDiag && raw.length && margined.length) {
        logMarginBakeDiagnostics("A" + (Number(k) + 1), raw, margined, m.beforeSec, m.afterSec, fps);
        loggedDiag = true;
      }
    }
    perTrackRanges = next;
    appliedMargins = {
      beforeSec: m.beforeSec,
      afterSec: m.afterSec,
      minSilenceSec: m.minSilenceSec
    };
    rangesFromValidate = Object.keys(perTrackRawRanges).length > 0;
    if (!quiet) {
      log("Margins live · B=" + m.beforeSec.toFixed(3) + "s A=" + m.afterSec.toFixed(3) +
        "s minSilence=" + m.minSilenceSec.toFixed(3) + "s · raw=" + rawTotal +
        " → cutRanges=" + total + " · keys=[" + Object.keys(next).join(", ") + "]" +
        (fps ? (" · fps=" + fps.toFixed(3)) : ""));
      for (k in next) {
        if (!next.hasOwnProperty(k) || !next[k] || !next[k].length) continue;
        log("  A" + (Number(k) + 1) + " sample " + formatRangeSample(next[k], 3) +
          " (n=" + next[k].length + ")");
      }
    }
    return perTrackRanges;
  }
  function currentSequenceSettingsKey() {
    var data = inventoryCache || sequenceCache;
    if (!data) return "";
    var sid = data.sequenceID != null ? String(data.sequenceID) : "";
    if (sid) return sid;
    var name = data.sequenceName != null ? String(data.sequenceName) : "";
    return name ? ("name:" + name) : "";
  }
  function collectGlobalsFromUi() {
    return {
      minSilenceMs: Math.max(50, numInput("minSilenceMs", 350)),
      minTalkMs: Math.max(0, numInput("minTalkMs", 200)),
      marginBeforeMs: Math.max(0, numInput("marginBeforeMs", 80)),
      marginAfterMs: Math.max(0, numInput("marginAfterMs", 80))
    };
  }
  function applyGlobalsToUi(globals) {
    var g = globals || {};
    var map = {
      minSilenceMs: g.minSilenceMs,
      minTalkMs: g.minTalkMs,
      marginBeforeMs: g.marginBeforeMs,
      marginAfterMs: g.marginAfterMs
    };
    var id, el, v;
    for (id in map) {
      if (!map.hasOwnProperty(id)) continue;
      el = document.getElementById(id);
      if (!el) continue;
      v = Number(map[id]);
      if (isNaN(v)) continue;
      el.value = String(v);
    }
  }
  function collectTrackPrefsFromUi() {
    var data = inventoryCache || sequenceCache;
    var tracks = (data && data.audioTracks) || [];
    var out = {}, i, idx, ui;
    for (i = 0; i < tracks.length; i++) {
      idx = Number(tracks[i].index);
      if (isNaN(idx) || idx < 0) continue;
      ui = trackUi(idx);
      out[String(idx)] = {
        enabled: !!ui.enabled,
        mode: ui.mode === "manual" ? "manual" : "auto",
        manualDb: isNaN(ui.manualDb) ? -40 : ui.manualDb,
        streamIndex: isNaN(ui.streamIndex) ? 0 : ui.streamIndex
      };
    }
    return out;
  }
  function applyTrackPrefsToUi(prefs) {
    if (!prefs || typeof prefs !== "object") return;
    var k, p, en, mode, man, stream;
    for (k in prefs) {
      if (!prefs.hasOwnProperty(k)) continue;
      p = prefs[k] || {};
      en = document.getElementById("en_" + k);
      mode = document.getElementById("mode_" + k);
      man = document.getElementById("manual_" + k);
      stream = document.getElementById("stream_" + k);
      if (en) en.checked = !!p.enabled;
      if (mode) mode.value = (p.mode === "manual") ? "manual" : "auto";
      if (man && p.manualDb != null && !isNaN(Number(p.manualDb))) man.value = String(p.manualDb);
      if (stream && p.streamIndex != null && !isNaN(Number(p.streamIndex))) {
        var sv = String(Math.max(0, Math.floor(Number(p.streamIndex))));
        var hasOpt = false, oi;
        for (oi = 0; oi < stream.options.length; oi++) {
          if (String(stream.options[oi].value) === sv) { hasOpt = true; break; }
        }
        if (!hasOpt) {
          var opt = document.createElement("option");
          opt.value = sv;
          opt.textContent = "0:a:" + sv;
          stream.appendChild(opt);
        }
        stream.value = sv;
        applyStreamToClips(Number(k), Number(sv), "persisted");
      }
    }
  }
  function snapshotUiSettings() {
    var seqKey = currentSequenceSettingsKey();
    uiSettings.version = 1;
    uiSettings.globals = collectGlobalsFromUi();
    if (!uiSettings.tracksBySequence || typeof uiSettings.tracksBySequence !== "object") {
      uiSettings.tracksBySequence = {};
    }
    if (seqKey) {
      uiSettings.tracksBySequence[seqKey] = collectTrackPrefsFromUi();
    }
    return uiSettings;
  }
  function persistUiSettingsNow() {
    if (!bridge || typeof bridge.saveUiSettings !== "function") return Promise.resolve(null);
    if (settingsLoadQuiet) return Promise.resolve(null);
    var payload = snapshotUiSettings();
    settingsSaving = true;
    return bridge.saveUiSettings(payload).then(function (res) {
      settingsSaving = false;
      if (res && res.ok) {
        if (!uiSettings.__loggedSavePath) {
          uiSettings.__loggedSavePath = true;
          log("Settings persist ON · " + (res.path || "userData") +
            (res.written && res.written.length > 1 ? " (+CEP mirror)" : "") +
            " · survives full PC reboot");
        }
      } else if (res && res.message) {
        log("WARN settings save: " + res.message);
      }
      return res;
    }).catch(function (e) {
      settingsSaving = false;
      log("WARN settings save failed: " + String(e && e.message ? e.message : e));
      return null;
    });
  }
  function schedulePersistUiSettings() {
    if (settingsLoadQuiet) return;
    if (settingsSaveTimer) clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(function () {
      settingsSaveTimer = null;
      persistUiSettingsNow();
    }, 120);
  }
  async function loadUiSettingsFromDisk() {
    if (!bridge || typeof bridge.loadUiSettings !== "function") {
      settingsReady = true;
      return null;
    }
    try {
      var res = await bridge.loadUiSettings();
      settingsLoadQuiet = true;
      if (res && res.data && typeof res.data === "object") {
        uiSettings = res.data;
        if (!uiSettings.globals || typeof uiSettings.globals !== "object") {
          uiSettings.globals = collectGlobalsFromUi();
        }
        if (!uiSettings.tracksBySequence || typeof uiSettings.tracksBySequence !== "object") {
          uiSettings.tracksBySequence = {};
        }
        applyGlobalsToUi(uiSettings.globals);
        log("Settings loaded · source=" + (res.source || "?") +
          " · B=" + Number(uiSettings.globals.marginBeforeMs || 0) +
          "ms A=" + Number(uiSettings.globals.marginAfterMs || 0) +
          "ms minSilence=" + Number(uiSettings.globals.minSilenceMs || 0) +
          "ms · path=" + (res.path || ""));
      } else {
        uiSettings.globals = collectGlobalsFromUi();
        log("Settings: using defaults (no saved file yet)");
      }
      settingsReady = true;
      return res;
    } catch (e) {
      settingsReady = true;
      log("WARN settings load failed: " + String(e && e.message ? e.message : e));
      return null;
    } finally {
      settingsLoadQuiet = false;
    }
  }
  function restoreTrackPrefsForActiveSequence() {
    var seqKey = currentSequenceSettingsKey();
    if (!seqKey || !uiSettings.tracksBySequence) return;
    var prefs = uiSettings.tracksBySequence[seqKey];
    if (!prefs) return;
    settingsLoadQuiet = true;
    try {
      applyTrackPrefsToUi(prefs);
      log("Track settings restored · sequence=" + seqKey +
        " · tracks=" + Object.keys(prefs).length);
    } finally {
      settingsLoadQuiet = false;
    }
  }
  function wireLiveMarginInputs() {
    var ids = ["marginBeforeMs", "marginAfterMs", "minSilenceMs", "minTalkMs"];
    var ii;
    for (ii = 0; ii < ids.length; ii++) {
      (function (id) {
        var el = document.getElementById(id);
        if (!el || el.__mazariMarginWired) return;
        el.__mazariMarginWired = true;
        function onLiveChange() {
          schedulePersistUiSettings();
          if (!Object.keys(perTrackRawRanges).length) return;
          rebuildPerTrackRangesFromLiveMargins();
          setActionButtons({
            cut: hasAnyRanges(perTrackRanges),
            revert: hasActiveBackup(),
            done: hasActiveBackup()
          });
        }
        el.addEventListener("change", onLiveChange);
        el.addEventListener("input", function () {
          // Debounced disk write while typing; bake margins on change/commit.
          schedulePersistUiSettings();
        });
      })(ids[ii]);
    }
  }
  function wireTrackPersistHandlers(trackIndex) {
    var ids = ["en_" + trackIndex, "mode_" + trackIndex, "manual_" + trackIndex, "stream_" + trackIndex];
    var i, el;
    for (i = 0; i < ids.length; i++) {
      el = document.getElementById(ids[i]);
      if (!el || el.__mazariPersistWired) continue;
      el.__mazariPersistWired = true;
      el.addEventListener("change", function () {
        schedulePersistUiSettings();
      });
    }
  }
  async function allocValidatePaths(trackIndex) {
    if (bridge && typeof bridge.allocValidatePaths === "function") {
      return bridge.allocValidatePaths(trackIndex);
    }
    var nr = nodeRequire();
    if (!nr) throw new Error("Cannot allocate temp WAV paths.");
    var pathMod = nr("path"), osMod = nr("os");
    var id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    var tag = "A" + (Number(trackIndex) + 1) + "-";
    return {
      id: id,
      rawPath: pathMod.join(osMod.tmpdir(), "mazari_raw_render_" + tag + id + ".wav"),
      monoPath: pathMod.join(osMod.tmpdir(), "mazari_mono_" + tag + id + ".wav")
    };
  }
  async function unlinkTemp(filePath) {
    if (!filePath) return false;
    if (bridge && typeof bridge.unlinkTemp === "function") {
      try { return !!(await bridge.unlinkTemp(filePath)); } catch (e) { return false; }
    }
    var nr = nodeRequire();
    if (!nr) return false;
    try {
      var fs = nr("fs");
      if (fs.existsSync(filePath)) { fs.unlinkSync(filePath); return true; }
    } catch (e2) {}
    return false;
  }
  async function transcodeToMono(rawPath, monoPath) {
    var res = await runFfmpeg(
      ["-hide_banner", "-y", "-i", rawPath, "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", monoPath],
      { mode: "text", timeoutMs: 600000 }
    );
    if (res.err) {
      throw new Error("Mono transcode failed: " + (res.err.message || res.err));
    }
    var nr = nodeRequire();
    if (nr) {
      try {
        if (!nr("fs").existsSync(monoPath)) throw new Error("Mono WAV missing after transcode.");
      } catch (e) {
        if (/Mono WAV missing/.test(String(e))) throw e;
      }
    }
    return monoPath;
  }
  /**
   * Stage 2 Validate for one track:
   * mute isolate → Premiere WAV export → unmute → mono FFmpeg → auto-threshold + silencedetect.
   * Mono WAV is timeline-accurate (no source in/out remapping).
   */
  async function validateTrack(trackIndex, jobIndex, totalJobs) {
    var label = "A" + (Number(trackIndex) + 1);
    var ui = trackUi(trackIndex);
    var minSilenceSec = Math.max(0.05, numInput("minSilenceMs", 350) / 1000);
    var talkSec = Math.max(0, numInput("minTalkMs", 200) / 1000);
    var marginBeforeSec = Math.max(0, numInput("marginBeforeMs", 80) / 1000);
    var marginAfterSec = Math.max(0, numInput("marginAfterMs", 80) / 1000);
    var seqDur = Number((inventoryCache || sequenceCache || {}).durationSeconds) || 0;
    var paths = await allocValidatePaths(trackIndex);
    var snapshot = null;
    var muteRestored = false;
    function basePct(stepFrac) {
      var start = 8 + (jobIndex / Math.max(1, totalJobs)) * 84;
      var end = 8 + ((jobIndex + 1) / Math.max(1, totalJobs)) * 84;
      return Math.floor(start + (end - start) * stepFrac);
    }
    try {
      setProgress(basePct(0.05), "Muting tracks (" + label + ")...", "active");
      log(label + " Validate: preparing mute isolation…");
      var prep = parseHost(await evalHost(
        'mazPrepareTrackForRender("' + esc(JSON.stringify({ trackIndex: Number(trackIndex) })) + '")',
        TIMEOUT_HEAVY_MS
      ));
      if (!prep.ok) throw new Error(prep.message || "mazPrepareTrackForRender failed");
      snapshot = prep.data && prep.data.snapshot ? prep.data.snapshot : null;
      if (!snapshot) throw new Error("Mute snapshot missing from prepare.");

      setProgress(basePct(0.2), "Rendering audio in Premiere Pro (" + label + ")...", "active");
      log(label + " Validate: exporting sequence mix → " + paths.rawPath);
      var exp = parseHost(await evalHost(
        'mazExportTrackAudioWav("' + esc(JSON.stringify({
          outputPath: paths.rawPath,
          workAreaType: 0
        })) + '")',
        TIMEOUT_HEAVY_MS
      ));
      if (!exp.ok) throw new Error(exp.message || "mazExportTrackAudioWav failed");
      if (exp.data && exp.data.durationSeconds && !seqDur) {
        seqDur = Number(exp.data.durationSeconds) || seqDur;
      }

      setProgress(basePct(0.4), "Transcoding render to mono (" + label + ")...", "active");
      log(label + " Validate: FFmpeg mono -ac 1 -ar 48000…");
      await transcodeToMono(paths.rawPath, paths.monoPath);
      await unlinkTemp(paths.rawPath);

      setProgress(basePct(0.55), "Unmuting tracks (" + label + ")...", "active");
      var rest = parseHost(await evalHost(
        'mazRestoreTrackMuteStates("' + esc(JSON.stringify({ snapshot: snapshot })) + '")',
        TIMEOUT_HEAVY_MS
      ));
      muteRestored = !!(rest && rest.ok);
      if (!rest.ok) log(label + " WARN unmute: " + (rest.message || "restore failed"));

      var durSec = seqDur > 0 ? seqDur : 0;
      var p20 = null, p80 = null, thresh;
      if (ui.mode === "manual") {
        thresh = ui.manualDb; if (isNaN(thresh)) thresh = -40;
        log(label + " Manual threshold=" + thresh + "dB (skip Pass A)");
      } else {
        setProgress(basePct(0.65), "Auto-threshold (astats) " + label + "…", "active");
        log(label + " Pass A (astats) on mono WAV…");
        var adapted = computeAdaptiveThreshold(
          await runAstats(paths.monoPath, 0, function (t) {
            var frac = durSec > 0.25 && t != null ? Math.min(0.99, Math.max(0, t / durSec)) : 0;
            setProgress(basePct(0.65 + 0.12 * frac), "Auto-threshold (astats) " + label + "…", "active");
          }),
          -40
        );
        thresh = adapted.threshold; p20 = adapted.noiseFloor; p80 = adapted.speechLevel;
        log(label + " Pass A done · P20=" + (p20 == null ? "n/a" : p20) +
          " P80=" + (p80 == null ? "n/a" : p80) + " thresh=" + thresh + "dB");
      }

      setProgress(basePct(0.8), "Silencedetect " + label + "…", "active");
      log(label + " Pass B (silencedetect) @ " + thresh + "dB…");
      var silence = await runSilenceDetect(
        paths.monoPath,
        0,
        thresh,
        minSilenceSec,
        function (t) {
          var frac = durSec > 0.25 && t != null ? Math.min(0.99, Math.max(0, t / durSec)) : 0;
          setProgress(basePct(0.8 + 0.12 * frac), "Silencedetect " + label + "…", "active");
        }
      );
      // Timeline-accurate mono render: no source→timeline remap.
      // Keep RAW (pre-margin) so post-Validate B/A edits can re-bake cut ranges.
      var rawMapped = absorbShortTalk(silence, talkSec);
      perTrackRawRanges[String(trackIndex)] = cloneRanges(rawMapped);
      var mapped = applyMarginsToSilence(
        perTrackRawRanges[String(trackIndex)],
        marginBeforeSec,
        marginAfterSec,
        seqDur,
        minSilenceSec,
        sequenceFps()
      );
      perTrackRanges[String(trackIndex)] = mapped;
      setCount(trackIndex, mapped.length);
      log(label + " Validate done · raw=" + rawMapped.length + " cutRanges=" + mapped.length +
        " margins B=" + marginBeforeSec.toFixed(3) + "s A=" + marginAfterSec.toFixed(3) + "s" +
        " rawSample=" + formatRangeSample(rawMapped, 2) +
        " cutSample=" + formatRangeSample(mapped, 2));
      logMarginBakeDiagnostics(label, rawMapped, mapped, marginBeforeSec, marginAfterSec, sequenceFps());
      return mapped;
    } finally {
      if (snapshot && !muteRestored) {
        try {
          setProgress(basePct(0.95), "Unmuting tracks (" + label + ")...", "active");
          await evalHost(
            'mazRestoreTrackMuteStates("' + esc(JSON.stringify({ snapshot: snapshot })) + '")',
            TIMEOUT_HEAVY_MS
          );
        } catch (re) {
          log(label + " unmute finally failed: " + String(re && re.message ? re.message : re));
        }
      }
      await unlinkTemp(paths.rawPath);
      await unlinkTemp(paths.monoPath);
    }
  }
  async function validate() {
    var inv = inventoryCache || sequenceCache;
    if (!inv) throw new Error("Refresh sequence first.");
    var tracks = inv.audioTracks || [], ti;
    var jobs = [];
    // Always wipe prior run keys so Validate never merges stale track ranges.
    perTrackRanges = {};
    perTrackRawRanges = {};
    rangesFromValidate = false;
    appliedMargins = { beforeSec: null, afterSec: null, minSilenceSec: null };
    setProgress(5, "Starting…", "active");
    for (ti = 0; ti < tracks.length; ti++) {
      var idx = Number(tracks[ti].index);
      if (!trackUi(idx).enabled) { setCount(idx, 0); continue; }
      jobs.push(idx);
    }
    if (!jobs.length) {
      setProgress(100, "Validate complete · 0 tracks", "done");
      return perTrackRanges;
    }
    log("Validate scoped to [" + jobs.map(function (j) { return "A" + (j + 1); }).join(", ") + "] · perTrackRanges cleared");
    setProgress(6, "Capturing pre-analysis timeline state…", "active");
    await loadHost(TIMEOUT_HEAVY_MS);
    // Capture clean mute/solo/lock/sync/target/linkedSelection + clip links BEFORE mute isolation.
    var preAnalysisState = null;
    try {
      var cap = parseHost(await evalHost("mazCaptureTimelineState()", TIMEOUT_HEAVY_MS));
      if (cap.ok && cap.data && cap.data.snapshot) {
        preAnalysisState = {
          snapshot: cap.data.snapshot,
          clipLinkMaps: cap.data.clipLinkMaps || []
        };
        log("Pre-analysis timeline state captured · audioTracks=" +
          ((cap.data.audioTrackCount != null) ? cap.data.audioTrackCount : "?") +
          " · linkMaps=" + ((cap.data.clipLinkMaps && cap.data.clipLinkMaps.length) || 0));
      } else {
        log("WARN pre-analysis capture: " + (cap.message || "snapshot missing"));
      }
    } catch (capErr) {
      log("WARN pre-analysis capture failed: " + String(capErr && capErr.message ? capErr.message : capErr));
    }
    var totalRanges = 0, ji;
    try {
      setProgress(8, "Preparing timeline…", "active");
      for (ji = 0; ji < jobs.length; ji++) {
        var mapped = await validateTrack(jobs[ji], ji, jobs.length);
        totalRanges += (mapped && mapped.length) ? mapped.length : 0;
        await yieldUi(20);
      }
      prunePerTrackRangesToEnabled();
      // Final bake with live settings (same as Cut will use if unchanged).
      rebuildPerTrackRangesFromLiveMargins();
    } finally {
      // Restore FULL original timeline immediately when analysis ends —
      // strictly before Cut / Stage 4 cut-point placement.
      if (preAnalysisState) {
        try {
          setProgress(98, "Restoring full timeline state…", "active");
          log("Restoring full timeline state (before cut points)…");
          var rest = parseHost(await evalHost(
            'mazRestoreTimelineState("' + esc(JSON.stringify(preAnalysisState)) + '")',
            TIMEOUT_HEAVY_MS
          ));
          if (rest.ok) {
            var pr = rest.data && rest.data.postRestore ? rest.data.postRestore : {};
            log("Full timeline restored before cut points · mute/solo/locks/sync/targets/linkedSelection" +
              " · safetyRelinked=" + (pr.relinkedSegments || 0));
          } else {
            log("WARN timeline restore: " + (rest.message || "restore failed"));
          }
        } catch (restErr) {
          log("WARN timeline restore failed: " + String(restErr && restErr.message ? restErr.message : restErr));
        }
      }
    }
    setProgress(100, "Validate complete · " + totalRanges + " silence ranges", "done");
    return perTrackRanges;
  }
  async function refreshSequence(opts) {
    opts = opts || {};
    var quiet = !!opts.quiet;
    // Never use 120s for sequence inspect — large timelines / post-revert need HEAVY.
    var rpcMs = (typeof opts.timeoutMs === "number" && opts.timeoutMs > 0)
      ? opts.timeoutMs
      : TIMEOUT_HEAVY_MS;
    if (btnRefresh) btnRefresh.disabled = true;
    setStatus("pending", "Inspecting sequence…");
    setProgress(10, "Inspecting active sequence...", "active");
    try {
      await loadHost(rpcMs);
      // Orphan __AutoCut_Backup_* left if Done GC was interrupted — never touch active session backup
      fireOrphanBackupSweepAsync();
      var result = parseHost(await evalHost("getSequenceInfo()", rpcMs));
      if (!result.ok || !result.data) {
        setProgress(currentProgressPct || 10, "Inspect failed", "error");
        setStatus("error", "Inspect failed"); log(result.message || "getSequenceInfo failed");
        sequenceCache = null; renderMeta(null); if (trackListEl) trackListEl.innerHTML = "";
        if (!quiet) playNotificationSound("error");
        return;
      }
      sequenceCache = result.data;
      inventoryCache = result.data;
      perTrackRanges = {};
      perTrackRawRanges = {};
      rangesFromValidate = false;
      appliedMargins = { beforeSec: null, afterSec: null, minSilenceSec: null };
      // Keep activeBackupId across refresh so Revert/Done stay available after cut.
      setActionButtons({ cut: false, revert: hasActiveBackup(), done: hasActiveBackup() });
      renderMeta(result.data);
      var nGroups = (result.data.characterGroups && result.data.characterGroups.length) || 0;
      var nVClips = (result.data.videoClips && result.data.videoClips.length) || 0;
      log("Inventory v" + (result.data.inventoryVersion || 1) +
        " · A-clips=" + ((result.data.audioClips && result.data.audioClips.length) || 0) +
        " · V-clips=" + nVClips +
        " · groups=" + nGroups);
      if (result.data.characterGroups) {
        var gi;
        for (gi = 0; gi < Math.min(result.data.characterGroups.length, 12); gi++) {
          var g = result.data.characterGroups[gi];
          var gA = (g.audio || []).map(function (a) { return "A" + (Number(a) + 1); }).join("+");
          var gV = (g.video || []).map(function (v) { return "V" + (Number(v) + 1); }).join("+");
          log("  " + (g.trackName || ("A" + (g.trackIndex + 1))) + " group=" +
            [gV, gA].filter(Boolean).join("+") + " · " + (g.method || "none"));
        }
      }
      // Stream probing is optional metadata for UI badges; Validate uses Premiere mono render.
      setStatus("pending", "Probing media streams…");
      setProgress(25, "Probing audio streams (0/?)...", "active");
      await enrichSequenceStreams(sequenceCache);
      inventoryCache = sequenceCache;
      logStreamMapping(sequenceCache);
      renderTracks(sequenceCache);
      var nTracks = (result.data.audioTracks && result.data.audioTracks.length) || 0;
      setProgress(100, "Sequence ready · " + nTracks + " audio tracks", "done");
      setStatus("ok", "Ready · " + (result.data.sequenceName || "sequence"));
      log("Sequence inspected · audioTracks=" + nTracks);
      if (!quiet) playNotificationSound("success");
    } catch (e) {
      setProgress(currentProgressPct || 0, "Inspect failed", "error");
      setStatus("error", "Inspect failed"); log(String(e && e.message ? e.message : e));
      if (!quiet) playNotificationSound("error");
    } finally { if (btnRefresh) btnRefresh.disabled = false; }
  }
  function enabledTrackIndexes() {
    var tracks = (sequenceCache && sequenceCache.audioTracks) || [], out = [], i;
    for (i = 0; i < tracks.length; i++) {
      var idx = Number(tracks[i].index);
      if (trackUi(idx).enabled) out.push(idx);
    }
    return out;
  }
  function hasAnyRanges(map) {
    var k; for (k in map) if (map.hasOwnProperty(k) && map[k] && map[k].length) return true;
    return false;
  }
  /** Keep only enabled-track keys so Cut never inherits stale ranges from prior Validate runs. */
  function scopePerTrackRanges(map, enabled) {
    var out = {}, i, k;
    for (i = 0; i < (enabled || []).length; i++) {
      k = String(enabled[i]);
      if (map && map.hasOwnProperty(k) && map[k] && map[k].length) out[k] = map[k];
    }
    return out;
  }
  function prunePerTrackRangesToEnabled() {
    var enabled = enabledTrackIndexes();
    perTrackRawRanges = scopePerTrackRanges(perTrackRawRanges, enabled);
    if (Object.keys(perTrackRawRanges).length) {
      return rebuildPerTrackRangesFromLiveMargins({ quiet: true });
    }
    perTrackRanges = scopePerTrackRanges(perTrackRanges, enabled);
    return perTrackRanges;
  }
  function clearTrackRange(trackIndex) {
    var k = String(trackIndex);
    if (perTrackRanges && perTrackRanges.hasOwnProperty(k)) delete perTrackRanges[k];
    if (perTrackRawRanges && perTrackRawRanges.hasOwnProperty(k)) delete perTrackRawRanges[k];
    setCount(trackIndex, 0);
  }
  async function onAnalyze() {
    if (btnAnalyze) btnAnalyze.disabled = true;
    setStatus("pending", "Validating…");
    setProgress(5, "Starting…", "active");
    log("Validate start (capture state → mute → render → restore full timeline → mono → auto-threshold).");
    await yieldUi(20);
    try {
      if (!inventoryCache && !sequenceCache) {
        throw new Error("Refresh sequence first to build timeline inventory.");
      }
      resolveFfmpeg();
      await yieldUi(20);
      await validate();
      setStatus("ok", "Validate complete");
      log("perTrackRanges keys: " + Object.keys(perTrackRanges).join(", ") +
        (rangesFromValidate ? " (margins applied live; raw retained for re-bake)" : "") +
        (appliedMargins.beforeSec != null
          ? " · B=" + Number(appliedMargins.beforeSec).toFixed(3) + "s A=" + Number(appliedMargins.afterSec).toFixed(3) + "s"
          : "") +
        " · timeline restored before cut points");
      setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: hasActiveBackup(), done: hasActiveBackup() });
      playNotificationSound("success");
    } catch (e) {
      setProgress(currentProgressPct || 0, "Validate failed", "error");
      setStatus("error", "Validate failed"); log(String(e && e.message ? e.message : e));
      setActionButtons({ cut: false, revert: hasActiveBackup(), done: hasActiveBackup() });
      playNotificationSound("error");
    } finally { if (btnAnalyze) btnAnalyze.disabled = false; }
  }
  async function onCut() {
    if (!hasAnyRanges(perTrackRanges)) { log("No silence ranges to cut."); return; }
    var enabledPre = enabledTrackIndexes();
    var conflicts = linkedGroupConflicts(enabledPre);
    if (conflicts.length) {
      var msgParts = [], ci;
      for (ci = 0; ci < conflicts.length; ci++) {
        var cf = conflicts[ci];
        var labels = cf.tracks.map(function (ti) { return "A" + (Number(ti) + 1); }).join("+");
        msgParts.push(cf.group + " → checked " + labels);
      }
      var conflictMsg = "Conflicting tracks in same linked group: " + msgParts.join("; ") +
        ". Uncheck game/desktop audio so only one mic track per group is enabled (e.g. A6 not A5+A6).";
      log(conflictMsg);
      setStatus("error", "Duplicate linked tracks");
      setProgress(currentProgressPct || 0, "Duplicate linked tracks", "error");
      playNotificationSound("error");
      return;
    }
    if (btnCut) btnCut.disabled = true;
    if (btnRevert) btnRevert.disabled = true;
    if (btnDone) btnDone.disabled = true;
    setStatus("pending", "Stage 3–5: backup + razor + delete…");
    setProgress(5, "Creating revert snapshot...", "active");
    try {
      await loadHost();
      // Stage 3 — mandatory verified snapshot before any timeline modification
      log("Stage 3: createRevertSnapshot before razor…");
      var snapRaw = parseHost(await evalHost("createRevertSnapshot()", TIMEOUT_HEAVY_MS));
      if (snapRaw.timeout) throw new Error(snapRaw.message || "createRevertSnapshot timed out");
      if (!snapRaw.ok || !snapRaw.data) throw new Error(snapRaw.message || "createRevertSnapshot failed");
      setBackupState(snapRaw.data);
      if (!activeBackupId) throw new Error("createRevertSnapshot did not return backupId");
      if (!(revertSnapshot.backupId || revertSnapshot.backupSequenceId || revertSnapshot.backupName)) {
        throw new Error("Snapshot missing backupId/backupName — aborting before razor.");
      }
      log("Stage 3 OK · working=\"" + (revertSnapshot.originalName || revertSnapshot.workingSequenceName || "Sequence") +
        "\" · backup=\"" + (revertSnapshot.backupName || "(unnamed)") +
        "\" · bin=" + (revertSnapshot.backupBin || "_AutoCut_Backups") +
        " · backupId=" + activeBackupId);
      setProgress(10, "Setting up cut points...", "active");
      var enabled = enabledTrackIndexes();
      conflicts = linkedGroupConflicts(enabled);
      if (conflicts.length) {
        throw new Error("Duplicate linked-group tracks still enabled — aborting cut.");
      }
      // Re-bake cut ranges from Validate RAW using LIVE margin B/A (post-Validate edits apply).
      perTrackRawRanges = scopePerTrackRanges(perTrackRawRanges, enabled);
      var liveMargins = readLiveMargins();
      var scopedRanges;
      if (Object.keys(perTrackRawRanges).length) {
        rebuildPerTrackRangesFromLiveMargins();
        scopedRanges = scopePerTrackRanges(perTrackRanges, enabled);
        perTrackRanges = scopedRanges;
      } else {
        scopedRanges = scopePerTrackRanges(perTrackRanges, enabled);
        perTrackRanges = scopedRanges;
      }
      if (!hasAnyRanges(scopedRanges)) {
        throw new Error("No silence ranges for the currently enabled track(s). Re-run Validate.");
      }
      // Ranges already include live B/A → host must not re-apply (pass 0 + rangesFromValidate).
      // Put margin flags FIRST so a truncated evalScript payload cannot lose them and
      // fall back to host default 80ms (which stacked on B=70ms ≈ ~4 frames @25–30fps).
      var marginsAlreadyApplied = Object.keys(perTrackRawRanges).length > 0 || !!rangesFromValidate;
      var fpsCut = sequenceFps();
      var diagKey = enabled.length ? String(enabled[0]) : null;
      if (diagKey && perTrackRawRanges[diagKey] && scopedRanges[diagKey]) {
        logMarginBakeDiagnostics(
          "Cut A" + (Number(diagKey) + 1),
          perTrackRawRanges[diagKey],
          scopedRanges[diagKey],
          liveMargins.beforeSec,
          liveMargins.afterSec,
          fpsCut
        );
      }
      log("Cut scope · enabled=[" + enabled.map(function (ti) { return "A" + (ti + 1); }).join(",") +
        "] · perTrackKeys=[" + Object.keys(scopedRanges).join(", ") + "]" +
        " · margins B=" + liveMargins.beforeSec.toFixed(3) + "s A=" + liveMargins.afterSec.toFixed(3) +
        "s minSilence=" + liveMargins.minSilenceSec.toFixed(3) + "s" +
        (marginsAlreadyApplied ? " (baked into perTrackRanges; host apply=0)" : " (host will apply)") +
        (fpsCut ? (" · fps=" + fpsCut.toFixed(3)) : ""));
      var params = {
        rangesFromValidate: !!marginsAlreadyApplied,
        marginsAlreadyApplied: !!marginsAlreadyApplied,
        marginBeforeSec: marginsAlreadyApplied ? 0 : liveMargins.beforeSec,
        marginAfterSec: marginsAlreadyApplied ? 0 : liveMargins.afterSec,
        liveMarginBeforeSec: liveMargins.beforeSec,
        liveMarginAfterSec: liveMargins.afterSec,
        minSilenceSec: liveMargins.minSilenceSec,
        enabledTracks: enabled,
        silenceMode: "keepSpaces",
        perTrackIndependent: enabled.length > 1,
        cutLinkedItems: true,
        clearInOut: true,
        // Prelink-during-cut mode: Stage 4/5 keep links during edits; post is safety-only.
        deferClipRelink: false,
        cutMode: "razorOnly",
        perTrackRanges: scopedRanges
      };
      // Preview Stage 5 classification in the UI log (host rebuilds the authoritative plan).
      var seqDurPreview = Number((inventoryCache || sequenceCache || {}).durationSeconds) || 0;
      var eiPrev;
      for (eiPrev = 0; eiPrev < enabled.length; eiPrev++) {
        var preview = buildAlternatingPlan(
          scopedRanges[String(enabled[eiPrev])] || [],
          seqDurPreview
        );
        log("A" + (enabled[eiPrev] + 1) + " Stage 5 plan · first=" + preview.firstKind +
          " · sections=" + preview.sections.length +
          " · delete=" + preview.deleteCount + " keep=" + preview.keepCount +
          " · cutSample=" + formatRangeSample(scopedRanges[String(enabled[eiPrev])] || [], 2));
      }
      log("Stage 4: runAutoRazor (cutMode=razorOnly, marginsAlreadyApplied=" + !!marginsAlreadyApplied +
        ", live B=" + liveMargins.beforeSec.toFixed(3) + "s A=" + liveMargins.afterSec.toFixed(3) + "s)…");
      var raw = await evalHost('runAutoRazor("' + esc(JSON.stringify(params)) + '")', TIMEOUT_HEAVY_MS);
      var result = parseHost(raw);
      if (result.timeout) throw new Error(result.message || "runAutoRazor timed out");
      if (hostMissingFn(raw, "runAutoRazor")) {
        throw new Error("Host missing runAutoRazor — reload the Mazari AutoCut CEP panel.");
      }
      log(result.message || "runAutoRazor finished");
      if (result.data && result.data.marginInfo) {
        var mi4 = result.data.marginInfo;
        log("Stage 4 margins · live B=" +
          (mi4.liveBeforeSec != null ? Number(mi4.liveBeforeSec).toFixed(3) : "?") +
          "s A=" + (mi4.liveAfterSec != null ? Number(mi4.liveAfterSec).toFixed(3) : "?") +
          "s · hostEffective B=" + Number(mi4.effectiveBeforeSec || 0).toFixed(3) +
          "s A=" + Number(mi4.effectiveAfterSec || 0).toFixed(3) +
          "s · rangesFromValidate=" + !!mi4.rangesFromValidate +
          " · mode=" + (mi4.marginMode || "?") +
          " · preparedRanges=" + (mi4.preparedRangeCount != null ? mi4.preparedRangeCount : "?") +
          " · sample=" + (mi4.samplePrepared || "(n/a)") +
          (mi4.sampleDiag ? (" · diag=" + mi4.sampleDiag) : ""));
      }
      if (result.data && result.data.postCutRestoreMessage) {
        log(result.data.postCutRestoreMessage);
      }
      var frozenGroups = (result.data && result.data.frozenGroups) ? result.data.frozenGroups : null;
      var clipLinkMaps = (result.data && result.data.clipLinkMaps) ? result.data.clipLinkMaps : null;
      if (clipLinkMaps && clipLinkMaps.length) {
        var lmi, linkedGroups = 0;
        for (lmi = 0; lmi < clipLinkMaps.length; lmi++) {
          if (clipLinkMaps[lmi] && clipLinkMaps[lmi].wasLinked) linkedGroups++;
        }
        log("Stage 4 link-before-razor · groups=" + clipLinkMaps.length +
          " · wasLinked=" + linkedGroups +
          " · safetyRelinked=" + ((result.data.postCutRestore && result.data.postCutRestore.relinkedSegments) || 0));
      }
      if (result.data && result.data.trackSummaries) {
        var i, j;
        for (i = 0; i < result.data.trackSummaries.length; i++) {
          var ts = result.data.trackSummaries[i];
          var isoV = (ts.isolatedVideoTracks || []).map(function (v) { return "V" + (Number(v) + 1); }).join(",");
          var isoA = (ts.isolatedAudioTracks || []).map(function (a) { return "A" + (Number(a) + 1); }).join(",");
          log(
            (ts.trackName || ts.trackLabel || ("A" + (ts.trackIndex + 1))) +
            " bounds=" + (ts.boundariesTotal != null ? ts.boundariesTotal : "?") +
            " razors=" + (ts.razorsApplied || 0) +
            " mode=" + (ts.cutMode || "razorOnly") +
            " isoV=[" + isoV + "] isoA=[" + isoA + "]" +
            " group=" + ((ts.linkedLabels && ts.linkedLabels.length) ? ts.linkedLabels.join("+") : "(solo)") +
            " wasLinked=" + (!!ts.wasLinked) +
            " prelinked=" + (ts.prelinked || 0) +
            " safety=" + (ts.safetyRelinked || 0)
          );
          if (ts.errors && ts.errors.length) {
            for (j = 0; j < ts.errors.length; j++) log("  ERR " + String(ts.errors[j]));
          } else if (ts.error) {
            log("  ERR " + String(ts.error));
          }
        }
      }
      if (result.data && result.data.errors && result.data.errors.length) {
        log("runAutoRazor errors: " + result.data.errors.length);
      }
      if (!result.ok) throw new Error(result.message || "runAutoRazor failed");
      setProgress(55, "Performing cuts...", "active");
      // Stage 5 — alternating Delete/Keep; reuse Stage-4 frozen groups + clip-link maps.
      var delParams = {
        rangesFromValidate: !!marginsAlreadyApplied,
        marginsAlreadyApplied: !!marginsAlreadyApplied,
        marginBeforeSec: marginsAlreadyApplied ? 0 : liveMargins.beforeSec,
        marginAfterSec: marginsAlreadyApplied ? 0 : liveMargins.afterSec,
        liveMarginBeforeSec: liveMargins.beforeSec,
        liveMarginAfterSec: liveMargins.afterSec,
        minSilenceSec: liveMargins.minSilenceSec,
        minDeleteSec: 0.02,
        enabledTracks: enabled,
        frozenGroups: frozenGroups,
        clipLinkMaps: clipLinkMaps,
        cutMode: "alternatingDelete",
        perTrackRanges: scopedRanges
      };
      log("Stage 5: executeAlternatingSectionPlan (link-before-delete" +
        (frozenGroups ? ", frozen groups" : "") +
        (clipLinkMaps ? ", clip-link maps" : "") +
        ", margins B=" + liveMargins.beforeSec.toFixed(3) + "s A=" + liveMargins.afterSec.toFixed(3) + "s)…");
      var delRaw = await evalHost(
        'executeAlternatingSectionPlan("' + esc(JSON.stringify(delParams)) + '")',
        TIMEOUT_HEAVY_MS
      );
      var delResult = parseHost(delRaw);
      if (delResult.timeout) throw new Error(delResult.message || "executeAlternatingSectionPlan timed out");
      if (hostMissingFn(delRaw, "executeAlternatingSectionPlan")) {
        throw new Error("Host missing executeAlternatingSectionPlan — reload the Mazari AutoCut CEP panel.");
      }
      log(delResult.message || "executeAlternatingSectionPlan finished");
      if (delResult.data && delResult.data.marginInfo) {
        var mi5 = delResult.data.marginInfo;
        log("Stage 5 margins · live B=" +
          (mi5.liveBeforeSec != null ? Number(mi5.liveBeforeSec).toFixed(3) : "?") +
          "s A=" + (mi5.liveAfterSec != null ? Number(mi5.liveAfterSec).toFixed(3) : "?") +
          "s · hostEffective B=" + Number(mi5.effectiveBeforeSec || 0).toFixed(3) +
          "s A=" + Number(mi5.effectiveAfterSec || 0).toFixed(3) +
          "s · rangesFromValidate=" + !!mi5.rangesFromValidate +
          " · mode=" + (mi5.marginMode || "?") +
          " · preparedRanges=" + (mi5.preparedRangeCount != null ? mi5.preparedRangeCount : "?") +
          " · sample=" + (mi5.samplePrepared || "(n/a)") +
          (mi5.sampleDiag ? (" · diag=" + mi5.sampleDiag) : ""));
      }
      if (delResult.data && delResult.data.postCutRestoreMessage) {
        log(delResult.data.postCutRestoreMessage);
      }
      if (delResult.data && delResult.data.postCutRestore) {
        log("Stage 5 post-delete safety · safetyRelinked=" +
          (delResult.data.postCutRestore.relinkedSegments || 0) +
          " (early-out when already linked)");
      }
      if (delResult.data && delResult.data.trackSummaries) {
        for (i = 0; i < delResult.data.trackSummaries.length; i++) {
          var ds = delResult.data.trackSummaries[i];
          log(
            (ds.trackName || ("A" + (ds.trackIndex + 1))) +
            " first=" + (ds.firstKind || "?") +
            " sections=" + (ds.sectionsTotal != null ? ds.sectionsTotal : "?") +
            " delete=" + (ds.regionsCut || 0) + "/" + (ds.regionsTotal || 0) +
            " lifted=" + (ds.clipsLifted || 0) +
            (ds.liftIndexClips != null ? (" idx=" + ds.liftIndexClips + "/qe" + (ds.liftIndexQe || 0) + "/dom" + (ds.liftIndexDom || 0)) : "") +
            (ds.liftMode ? (" liftMode=" + ds.liftMode) : "") +
            " group=" + ((ds.linkedLabels && ds.linkedLabels.length) ? ds.linkedLabels.join("+") : "(solo)") +
            " wasLinked=" + (!!ds.wasLinked) +
            " prelinked=" + (ds.prelinked || 0) +
            " safety=" + (ds.safetyRelinked || 0)
          );
          if (ds.errors && ds.errors.length) {
            for (j = 0; j < ds.errors.length; j++) log("  ERR " + String(ds.errors[j]));
          } else if (ds.error) {
            log("  ERR " + String(ds.error));
          }
        }
      }
      if (delResult.data && delResult.data.errors && delResult.data.errors.length) {
        log("executeAlternatingSectionPlan errors: " + delResult.data.errors.length);
      }
      if (!delResult.ok) throw new Error(delResult.message || "executeAlternatingSectionPlan failed");
      setProgress(95, "Restoring full timeline state...", "active");
      await yieldUi(30);
      setProgress(100, "Auto-Cut complete", "done");
      setStatus("ok", "Auto-Cut complete");
      log("Stages 3–5 OK · working sequence unchanged · Revert/Done enabled · activeBackupId=" + activeBackupId);
      setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: true, done: true });
      playNotificationSound("success");
    } catch (e) {
      setProgress(currentProgressPct || 0, "Auto-Cut failed", "error");
      setStatus("error", "Auto-Cut failed");
      log(String(e && e.message ? e.message : e));
      setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: hasActiveBackup(), done: hasActiveBackup() });
      playNotificationSound("error");
    } finally {
      if (btnCut) btnCut.disabled = !hasAnyRanges(perTrackRanges);
    }
  }
  /** Client-side preview of Stage 5 first-section classifier (host rebuilds authoritatively). */
  function classifyFirstSection(silenceRanges, seqDur) {
    var plan = buildAlternatingPlan(silenceRanges, seqDur);
    return plan.firstKind;
  }
  function buildAlternatingPlan(silenceRanges, seqDur) {
    var ranges = (silenceRanges || []).slice().sort(function (a, b) { return a.start - b.start; });
    var dur = Number(seqDur) || 0;
    var tol = 0.02;
    var points = [0], i, t, sections = [];
    for (i = 0; i < ranges.length; i++) {
      if (!ranges[i]) continue;
      t = Number(ranges[i].start);
      if (!isNaN(t) && t > tol && (dur <= 0 || t < dur - tol)) points.push(t);
      t = Number(ranges[i].end);
      if (!isNaN(t) && t > tol && (dur <= 0 || t < dur - tol)) points.push(t);
    }
    points.sort(function (a, b) { return a - b; });
    var uniq = [points[0]];
    for (i = 1; i < points.length; i++) {
      if (Math.abs(points[i] - uniq[uniq.length - 1]) > 0.001) uniq.push(points[i]);
    }
    if (dur > 0) {
      if (Math.abs(uniq[uniq.length - 1] - dur) > 0.001) uniq.push(dur);
      else uniq[uniq.length - 1] = dur;
    }
    function isSilence(a, b) {
      var mid = (a + b) * 0.5, r;
      for (r = 0; r < ranges.length; r++) {
        if (!ranges[r]) continue;
        if (mid >= ranges[r].start - tol && mid <= ranges[r].end + tol) return true;
      }
      return false;
    }
    if (uniq.length < 2) {
      var kind0 = isSilence(0, dur > 0 ? dur : 0.001) ? "silence" : "speech";
      return {
        firstKind: kind0,
        sections: [{ index: 0, start: 0, end: dur, kind: kind0, action: kind0 === "silence" ? "Delete" : "Keep" }],
        deleteCount: kind0 === "silence" ? 1 : 0,
        keepCount: kind0 === "silence" ? 0 : 1
      };
    }
    for (i = 0; i < uniq.length - 1; i++) {
      if (!(uniq[i + 1] > uniq[i])) continue;
      var kind = isSilence(uniq[i], uniq[i + 1]) ? "silence" : "speech";
      sections.push({ index: sections.length, start: uniq[i], end: uniq[i + 1], kind: kind, action: "Keep" });
    }
    var firstKind = sections.length ? sections[0].kind : "speech";
    var deleteCount = 0, keepCount = 0;
    for (i = 0; i < sections.length; i++) {
      if (firstKind === "silence") sections[i].action = (i % 2 === 0) ? "Delete" : "Keep";
      else sections[i].action = (i % 2 === 0) ? "Keep" : "Delete";
      if (sections[i].action === "Delete") deleteCount++;
      else keepCount++;
    }
    return { firstKind: firstKind, sections: sections, deleteCount: deleteCount, keepCount: keepCount };
  }
  function hostMissingFn(rawStr, fnName) {
    var t = String(rawStr || "");
    var name = String(fnName || "");
    if (/^EvalScript error\.?$/i.test(t.replace(/^\s+|\s+$/g, ""))) return true;
    if (/ReferenceError/i.test(t)) return true;
    if (/is not a function/i.test(t)) return true;
    if (name) {
      var reDef = new RegExp(name + "\\s+is\\s+not\\s+defined", "i");
      var reUnd = new RegExp(name + ".*undefined", "i");
      if (reDef.test(t) || reUnd.test(t)) return true;
    }
    return false;
  }
  async function onRevert() {
    if (!hasActiveBackup()) { log("No active backup — run Auto-Cut first."); return; }
    if (btnRevert) { btnRevert.disabled = true; btnRevert.textContent = "Reverting…"; }
    if (btnDone) btnDone.disabled = true;
    // Immediate UI feedback — do not await loadHost first.
    setStatus("pending", "Reverting…");
    setProgress(15, "Switching to backup sequence...", "active");
    log("Revert clicked — restoring backup id=" + activeBackupId + "…");
    try {
      var payload = revertSnapshot || {
        backupId: activeBackupId,
        backupSequenceId: activeBackupId
      };
      var expr = 'revertAutoCut("' + esc(JSON.stringify(payload)) + '")';
      var raw = await evalHost(expr, TIMEOUT_HEAVY_MS);
      if (hostMissingFn(raw, "revertAutoCut")) {
        log("Host missing revertAutoCut — reloading bridge, then retry once…");
        await loadHost(TIMEOUT_HEAVY_MS);
        raw = await evalHost(expr, TIMEOUT_HEAVY_MS);
      }
      var result = parseHost(raw);
      if (result.timeout) throw new Error(result.message || "Revert timed out after " + (TIMEOUT_HEAVY_MS / 1000) + "s");
      if (!result.ok) throw new Error(result.message || result.error || "revertAutoCut failed");
      var restoredLabel = (result.data && (result.data.restoredSequenceName || result.data.restoredName))
        || (revertSnapshot && revertSnapshot.originalName)
        || "Sequence";
      log("Restored: \"" + restoredLabel +
        "\" · trashedCut=" + !!(result.data && result.data.trashedCutSequence) +
        " · trash=" + ((result.data && result.data.trashSequenceName) || "-") +
        " · id=" + ((result.data && (result.data.restoredId || result.data.restoredSequenceId)) || "?"));
      setProgress(85, "Refreshing track list...", "active");
      clearBackupState();
      setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: false, done: false });
      setStatus("ok", "Reverted");
      await refreshSequence({ quiet: true, heavy: true, timeoutMs: TIMEOUT_HEAVY_MS });
      setProgress(100, "Timeline reverted", "done");
      playNotificationSound("success");
    } catch (e) {
      setProgress(currentProgressPct || 0, "Revert failed", "error");
      setStatus("error", "Revert failed");
      log(String(e && e.message ? e.message : e));
      setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: hasActiveBackup(), done: hasActiveBackup() });
      playNotificationSound("error");
    } finally {
      if (btnRevert) btnRevert.textContent = "Revert (Undo)";
    }
  }
  function hostMissingDiscardFn(rawStr) {
    return hostMissingFn(rawStr, "discardRevertSnapshot");
  }
  function logDiscardCleanupResult(raw) {
    var rawStr = raw == null ? "(null)" : String(raw);
    log("Backup cleanup raw response: " + (rawStr.length > 500 ? rawStr.slice(0, 500) + "…" : rawStr));
    if (raw == null || rawStr === "" || rawStr === "undefined") {
      log("Backup cleanup error: empty host response");
      return { missingFn: false, ok: false };
    }
    if (hostMissingDiscardFn(rawStr)) {
      return { missingFn: true, ok: false, rawStr: rawStr };
    }
    try {
      var result = parseHost(raw);
      var removedN = result && result.data && typeof result.data.removed === "number"
        ? result.data.removed
        : (typeof result.removed === "number" ? result.removed : -1);
      var errList = (result && result.data && result.data.errors) || result.errors || [];
      var traceArr = (result && result.data && result.data.trace) || result.trace || [];
      if (traceArr && traceArr.length) {
        log("Backup cleanup trace: " + traceArr.join(" | "));
      }
      if (result && result.ok && removedN > 0) {
        log("Backup cleanup complete · removed=" + removedN +
          (result.data && result.data.removedBin ? " · bin removed" : ""));
        return { missingFn: false, ok: true, removed: removedN };
      }
      if (removedN === 0) {
        log("Backup cleanup failed: removed=0 — " +
          ((result && (result.message || result.error)) || "backup still present") +
          (errList && errList.length ? (" · errors=" + errList.join("; ")) : ""));
        return { missingFn: false, ok: false, removed: 0 };
      }
      log("Backup cleanup error: " + ((result && (result.message || result.error)) || rawStr));
      return { missingFn: false, ok: false };
    } catch (cbErr) {
      log("Backup cleanup callback error: " + String(cbErr && cbErr.message ? cbErr.message : cbErr) +
        " · raw=" + rawStr.slice(0, 200));
      return { missingFn: false, ok: false };
    }
  }
  var doneProgressTimer = null;
  var doneBusy = false;

  function stopDoneProgressTimer() {
    if (doneProgressTimer) {
      clearInterval(doneProgressTimer);
      doneProgressTimer = null;
    }
  }

  /**
   * Asymptotic ease from currentProgressPct toward 90% while Premiere cleanup runs.
   */
  function startDoneProgressEase() {
    stopDoneProgressTimer();
    doneProgressTimer = setInterval(function () {
      var cur = typeof currentProgressPct === "number" ? currentProgressPct : 15;
      if (cur >= 90) return;
      // Approach 90 asymptotically: gap * 0.12 each tick (~250ms)
      var next = cur + Math.max(0.35, (90 - cur) * 0.12);
      if (next > 90) next = 90;
      setProgress(next, "Cleaning up backup…", "active");
    }, 250);
  }

  /**
   * Run discardRevertSnapshot via RPC and resolve with cleanup outcome.
   * Retries once if the host function is missing after a reload.
   */
  function runDiscardBackup(snap, isRetry) {
    return new Promise(function (resolve) {
      var expr = "discardRevertSnapshot(" + JSON.stringify(JSON.stringify(snap || {})) + ")";
      log("Backup cleanup dispatch" + (isRetry ? " (retry)" : "") + ": " + expr.slice(0, 160));
      try {
        cs.evalScript(expr, function (raw) {
          var outcome = logDiscardCleanupResult(raw);
          if (outcome && outcome.missingFn && !isRetry) {
            log("Host missing discardRevertSnapshot — reloading bridge, then retry once…");
            loadHost(TIMEOUT_HEAVY_MS).then(function () {
              log("Host reload for Done OK — retrying discardRevertSnapshot");
              runDiscardBackup(snap, true).then(resolve);
            }).catch(function (loadErr) {
              log("Host reload for Done failed: " +
                String(loadErr && loadErr.message ? loadErr.message : loadErr));
              resolve({
                missingFn: true,
                ok: false,
                error: String(loadErr && loadErr.message ? loadErr.message : loadErr)
              });
            });
            return;
          }
          if (outcome && outcome.missingFn && isRetry) {
            log("Backup cleanup error: discardRevertSnapshot still missing after host reload · raw=" +
              String(outcome.rawStr || "").slice(0, 200));
          }
          resolve(outcome || { ok: false });
        });
      } catch (e) {
        log("Backup cleanup dispatch failed: " + String(e && e.message ? e.message : e));
        resolve({ ok: false, error: String(e && e.message ? e.message : e) });
      }
    });
  }

  // Keep legacy name for any callers; fire-and-forget orphan path still uses runDiscardBackup via onDone.
  function fireDiscardBackupAsync(snap, isRetry) {
    runDiscardBackup(snap, isRetry);
  }

  function fireOrphanBackupSweepAsync() {
    if (hasActiveBackup()) return;
    try {
      cs.evalScript("sweepOrphanBackups()", function (raw) {
        var rawStr = raw == null ? "(null)" : String(raw);
        if (/^EvalScript error\.?$/i.test(rawStr.replace(/^\s+|\s+$/g, ""))) {
          log("Orphan sweep EvalScript error.");
          return;
        }
        try {
          var result = parseHost(raw);
          var n = result && result.data && typeof result.data.removed === "number" ? result.data.removed : 0;
          if (n > 0) log("Orphan backup sweep · removed=" + n);
          else if (result && !result.ok) log("Orphan sweep: " + (result.message || rawStr.slice(0, 200)));
        } catch (e) {
          log("Orphan sweep raw: " + rawStr.slice(0, 200));
        }
      });
    } catch (e2) {}
  }

  async function onDone() {
    if (!hasActiveBackup()) { log("No active backup to discard."); return; }
    if (doneBusy) { log("Done already in progress."); return; }
    doneBusy = true;

    var snap = {
      backupId: (revertSnapshot && (revertSnapshot.backupId || revertSnapshot.backupSequenceId)) || activeBackupId,
      backupSequenceId: (revertSnapshot && (revertSnapshot.backupSequenceId || revertSnapshot.backupId)) || activeBackupId,
      backupName: (revertSnapshot && revertSnapshot.backupName) || ""
    };

    // Immediate UI feedback — call discardRevertSnapshot directly (no loadHost first).
    setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: false, done: false });
    if (btnDone) {
      btnDone.disabled = true;
      btnDone.textContent = "Cleaning…";
    }
    if (btnRevert) btnRevert.disabled = true;
    setStatus("pending", "Cleaning up backup…");
    setProgress(15, "Cleaning up backup…", "active");
    log("Done clicked — discarding backup id=" + (snap.backupId || "?") + "…");

    // Ease progress while Premiere RPC runs
    startDoneProgressEase();

    try {
      // runDiscardBackup already falls back to loadHost only if "is not a function"
      var outcome = await runDiscardBackup(snap, false);
      stopDoneProgressTimer();

      // Treat host timeout / dispatch failures as errors
      if (outcome && outcome.ok === false && outcome.error) {
        throw new Error(outcome.error);
      }
      if (outcome && outcome.missingFn) {
        throw new Error("discardRevertSnapshot missing in Premiere host");
      }

      var removed = outcome && typeof outcome.removed === "number" ? outcome.removed : -1;
      if (outcome && outcome.ok) {
        // 3) Success
        clearBackupState();
        setProgress(100, "Done — backup removed", "done");
        setStatus("ok", "Done — backup removed");
        log("Done complete · backup removed" + (removed >= 0 ? (" · removed=" + removed) : ""));
        setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: false, done: false });
        if (btnDone) btnDone.textContent = "Done";
        playNotificationSound("success");
        return;
      }

      // Soft success: removed=0 often means backup already gone — still clear UI state
      if (removed === 0) {
        clearBackupState();
        setProgress(100, "Done — backup removed", "done");
        setStatus("ok", "Done — backup removed");
        log("Done complete · backup already absent (removed=0)");
        setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: false, done: false });
        if (btnDone) btnDone.textContent = "Done";
        playNotificationSound("success");
        return;
      }

      throw new Error((outcome && (outcome.error || outcome.message)) || "Backup cleanup failed");
    } catch (e) {
      // 4) Error — keep backup id so user can retry Done
      stopDoneProgressTimer();
      setProgress(currentProgressPct || 15, "Backup cleanup failed", "error");
      setStatus("error", "Backup cleanup failed");
      log("Done failed: " + String(e && e.message ? e.message : e));
      setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: hasActiveBackup(), done: hasActiveBackup() });
      if (btnDone) {
        btnDone.textContent = "Done";
        btnDone.disabled = !hasActiveBackup();
      }
      playNotificationSound("error");
    } finally {
      doneBusy = false;
    }
  }
  function onHostProgressEvent(event) {
    try {
      var raw = event && event.data != null ? event.data : "";
      var data = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!data || typeof data !== "object") return;
      var pct = Number(data.pct);
      if (isNaN(pct)) return;
      setProgress(pct, data.label || "", pct >= 100 ? "done" : "active");
    } catch (e) {}
  }
  async function init() {
    setStatus("pending", "Connecting…");
    setProgress(5, "Connecting to Premiere...", "active");
    setActionButtons({ cut: false, revert: false, done: false });
    wireLogToggle();
    setLogOpen(false, { silent: true });
    wireLiveMarginInputs();
    try {
      // Load disk settings before sequence refresh so globals apply immediately.
      await loadUiSettingsFromDisk();
      log("Panel boot.");
      if (cs && typeof cs.addEventListener === "function") {
        cs.addEventListener(PROGRESS_EVENT, onHostProgressEvent);
      }
      // Boot only: short ping. Refresh/Revert/Done use loadHost() ≥ 120s default.
      await loadHost(TIMEOUT_PING_MS);
      setProgress(8, "Host script loaded...", "active");
      setStatus("ok", "Host ready");
      await refreshSequence();
    } catch (e) {
      setProgress(currentProgressPct || 0, "Init failed", "error");
      setStatus("error", "Init failed");
      log(String(e && e.message ? e.message : e));
    }
  }
  if (btnRefresh) btnRefresh.addEventListener("click", refreshSequence);
  if (btnAnalyze) btnAnalyze.addEventListener("click", onAnalyze);
  if (btnCut) btnCut.addEventListener("click", onCut);
  if (btnRevert) btnRevert.addEventListener("click", onRevert);
  if (btnDone) btnDone.addEventListener("click", onDone);
  wireLiveMarginInputs();
  // Flush pending settings before process exit so last edits survive reboot.
  window.addEventListener("beforeunload", function () {
    try {
      if (settingsSaveTimer) {
        clearTimeout(settingsSaveTimer);
        settingsSaveTimer = null;
      }
      if (!bridge || typeof bridge.saveUiSettings !== "function" || settingsLoadQuiet) return;
      snapshotUiSettings();
      bridge.saveUiSettings(uiSettings);
    } catch (eFlush) {}
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
