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
  var sequenceCache = null, perTrackRanges = {}, cachedFfmpeg = null;
  var activeBackupId = null, revertSnapshot = null;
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

  function log(msg) {
    if (logEl) logEl.textContent += (logEl.textContent ? "\n" : "") +
      "[" + new Date().toLocaleTimeString() + "] " + msg;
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
      var lastPtsTime = null;
      var rmsRe = /(?:lavfi\.astats\.Overall\.)?RMS_level\s*=\s*([-+0-9.]+|nan|-?inf)/gi;
      var ptsRe = /pts_time:\s*([0-9.]+)/g;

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
        var m, pm, raw, n, pt;
        ptsRe.lastIndex = 0;
        while ((pm = ptsRe.exec(text)) !== null) {
          pt = Number(pm[1]);
          if (!isNaN(pt) && isFinite(pt) && pt >= 0) lastPtsTime = pt;
        }
        rmsRe.lastIndex = 0;
        while ((m = rmsRe.exec(text)) !== null) {
          raw = String(m[1]).toLowerCase();
          if (raw === "nan" || raw.indexOf("inf") >= 0) continue;
          n = Number(m[1]);
          if (!isNaN(n) && isFinite(n) && n >= -85) {
            if (lastPtsTime != null && isFinite(lastPtsTime)) samples.push({ timeSec: lastPtsTime, rmsDb: n });
            else samples.push(n);
          }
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
    var samples = [], text = String(output || "");
    var re = /(?:lavfi\.astats\.Overall\.)?RMS_level\s*=\s*([-+0-9.]+|nan|-?inf)/gi, m;
    var ptsRe = /pts_time:\s*([0-9.]+)/g, pm, lastPts = null, raw, n, pt, slice, localPts;
    while ((m = re.exec(text)) !== null) {
      raw = String(m[1]).toLowerCase();
      if (raw === "nan" || raw.indexOf("inf") >= 0) continue;
      n = Number(m[1]);
      if (isNaN(n) || !isFinite(n) || n < -85) continue;
      slice = text.slice(Math.max(0, m.index - 180), m.index);
      ptsRe.lastIndex = 0;
      localPts = null;
      while ((pm = ptsRe.exec(slice)) !== null) {
        pt = Number(pm[1]);
        if (!isNaN(pt) && isFinite(pt) && pt >= 0) localPts = pt;
      }
      if (localPts != null) lastPts = localPts;
      if (lastPts != null && isFinite(lastPts)) samples.push({ timeSec: lastPts, rmsDb: n });
      else samples.push(n);
    }
    return samples;
  }
  function flattenRmsDb(samples) {
    var out = [], i, s, n;
    for (i = 0; i < (samples || []).length; i++) {
      s = samples[i];
      if (s != null && typeof s === "object") n = Number(s.rmsDb != null ? s.rmsDb : s.db);
      else n = Number(s);
      if (!isNaN(n) && isFinite(n)) out.push(n);
    }
    return out;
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
    var levels = flattenRmsDb(samples);
    if (!levels || levels.length < 8) return { ok: false, threshold: fb, noiseFloor: null, speechLevel: null };
    var sorted = levels.slice().sort(function (a, b) { return a - b; });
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
  /**
   * Official Ep: merge silences when intervening talk gap < max(minTimeOfTalk, 0.05).
   */
  function absorbShortTalk(silenceRanges, talkSec) {
    if (!silenceRanges || !silenceRanges.length) return silenceRanges || [];
    var minTalk = Math.max(Number(talkSec) || 0, 0.05); // Ep hard floor
    var silences = mergeRanges(silenceRanges), absorbed = silences.slice(), i;
    for (i = 0; i < silences.length - 1; i++) {
      var g0 = silences[i].end, g1 = silences[i + 1].start;
      if (g1 - g0 > 0 && g1 - g0 < minTalk) absorbed.push({ start: g0, end: g1 });
    }
    return mergeRanges(absorbed);
  }
  /**
   * Official El: keep silence if (end-start) >= max(minTimeOfSilence, 0.05).
   */
  function filterMinSilence(ranges, minSilenceSec) {
    var floor = Math.max(Number(minSilenceSec) || 0, 0.05);
    var out = [], i, s, e;
    for (i = 0; i < (ranges || []).length; i++) {
      s = Number(ranges[i].start); e = Number(ranges[i].end);
      if (!isNaN(s) && !isNaN(e) && isFinite(s) && isFinite(e) && (e - s) >= floor) {
        out.push({ start: s, end: e });
      }
    }
    return out;
  }
  /**
   * Normalize astats RMS into {timeSec,rmsDb}[]. Untimed samples get Official-like 50 Hz spacing (dt=0.02).
   */
  function normalizeRmsSeries(rmsSamples) {
    var out = [], i, s, t, db, needTimes = false;
    for (i = 0; i < (rmsSamples || []).length; i++) {
      s = rmsSamples[i];
      if (s != null && typeof s === "object") {
        t = Number(s.timeSec != null ? s.timeSec : s.t);
        db = Number(s.rmsDb != null ? s.rmsDb : s.db);
        if (!isNaN(db) && isFinite(db)) {
          if (isNaN(t) || !isFinite(t)) { t = NaN; needTimes = true; }
          out.push({ timeSec: t, rmsDb: db });
        }
      } else {
        db = Number(s);
        if (!isNaN(db) && isFinite(db)) {
          out.push({ timeSec: NaN, rmsDb: db });
          needTimes = true;
        }
      }
    }
    if (!out.length) return [];
    if (needTimes) {
      var dt = 0.02; // Official DBXValuesPerSecond=50
      for (i = 0; i < out.length; i++) {
        if (isNaN(out[i].timeSec) || !isFinite(out[i].timeSec)) out[i].timeSec = i * dt;
      }
    }
    out.sort(function (a, b) { return a.timeSec - b.timeSec; });
    return out;
  }
  /**
   * Official Ex analogue: nudge silencedetect edges to neighboring RMS speech↔silence crossings.
   * Falls back to original [start,end] when series empty / threshold non-finite.
   */
  function refineSilenceEdgesWithRms(intervals, rmsSamples, thresholdDb) {
    var out = [], i, start, end;
    if (!intervals || !intervals.length) return [];
    var series = normalizeRmsSeries(rmsSamples);
    var thresh = Number(thresholdDb);
    function copyOriginal() {
      var copied = [], j, a, b;
      for (j = 0; j < intervals.length; j++) {
        a = Number(intervals[j].start); b = Number(intervals[j].end);
        if (!isNaN(a) && !isNaN(b) && isFinite(a) && isFinite(b) && b > a) copied.push({ start: a, end: b });
      }
      return copied;
    }
    if (!series.length || !isFinite(thresh)) return copyOriginal();

    function findIndexAtOrAfter(t) {
      var lo = 0, hi = series.length - 1, mid, ans = series.length;
      while (lo <= hi) {
        mid = (lo + hi) >> 1;
        if (series[mid].timeSec >= t) { ans = mid; hi = mid - 1; }
        else lo = mid + 1;
      }
      return ans;
    }
    function crossingTime(i0, speechToSilence) {
      var a = series[i0], b = series[i0 + 1];
      if (!a || !b) return null;
      var d0 = a.rmsDb, d1 = b.rmsDb, den, frac;
      if (speechToSilence) {
        if (!(d0 >= thresh && d1 < thresh)) return null;
      } else {
        if (!(d0 < thresh && d1 >= thresh)) return null;
      }
      den = d0 - d1;
      frac = Math.abs(den) < 1e-9 ? 0 : (d0 - thresh) / den;
      if (frac < 0) frac = 0;
      if (frac > 1) frac = 1;
      return a.timeSec + frac * (b.timeSec - a.timeSec);
    }
    function refineEdge(tEdge, wantSpeechToSilence) {
      var win = 0.25, i0 = findIndexAtOrAfter(tEdge - win), i1 = findIndexAtOrAfter(tEdge + win);
      if (i1 >= series.length) i1 = series.length - 1;
      if (i0 >= series.length) i0 = Math.max(0, series.length - 2);
      var best = null, bestDist = Infinity, k, cross, dist;
      for (k = Math.max(0, i0 - 1); k < i1; k++) {
        cross = crossingTime(k, wantSpeechToSilence);
        if (cross == null || !isFinite(cross)) continue;
        dist = Math.abs(cross - tEdge);
        if (dist < bestDist) { bestDist = dist; best = cross; }
      }
      return best != null ? best : tEdge;
    }

    for (i = 0; i < intervals.length; i++) {
      start = Number(intervals[i].start);
      end = Number(intervals[i].end);
      if (isNaN(start) || isNaN(end) || !isFinite(start) || !isFinite(end) || !(end > start)) continue;
      var ns = refineEdge(start, true);
      var ne = refineEdge(end, false);
      if (!(ne > ns)) { ns = start; ne = end; }
      out.push({ start: ns, end: ne });
    }
    return out.length ? out : copyOriginal();
  }
  /**
   * Official Eq: when enabled, cluster silences whose starts are within minTimeBetweenCuts
   * and keep the longest silence in each cluster.
   */
  function applyMinTimeBetweenCuts(ranges, opts) {
    if (!opts || !opts.enabled) return ranges || [];
    var minSec = Number(opts.value);
    if (!(minSec > 0) || !ranges || !ranges.length) return ranges || [];
    var sorted = mergeRanges(ranges), out = [], i = 0, j, k, cluster, best, bestDur, dur;
    while (i < sorted.length) {
      cluster = [sorted[i]];
      j = i + 1;
      while (j < sorted.length && (sorted[j].start - cluster[cluster.length - 1].start) < minSec) {
        cluster.push(sorted[j]);
        j++;
      }
      best = cluster[0];
      bestDur = best.end - best.start;
      for (k = 1; k < cluster.length; k++) {
        dur = cluster[k].end - cluster[k].start;
        if (dur > bestDur) { best = cluster[k]; bestDur = dur; }
      }
      out.push({ start: best.start, end: best.end });
      i = j;
    }
    return out;
  }
  function readMinTimeBetweenCuts() {
    var enEl = document.getElementById("minTimeBetweenCutsEnabled");
    var enabled = enEl ? !!enEl.checked : false;
    var valueSec = Math.max(0, numInput("minTimeBetweenCutsMs", 1000) / 1000);
    return { enabled: enabled, value: valueSec };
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
    if (el) el.textContent = "Silences: " + n;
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
      var group = clip ? linkedGroup(clip) : "(no clips)";
      var streamIdx = clip ? Number(clip.sourceAudioStreamIndex) : 0;
      if (isNaN(streamIdx) || streamIdx < 0) streamIdx = 0;
      var streamCount = clip ? streamCountForPath(clip.mediaPath) : 0;
      if (!streamCount) streamCount = Math.max(streamIdx + 1, 2);
      // Never auto-check — track selection is 100% manual.
      var card = document.createElement("div");
      card.className = "track-card";
      card.innerHTML =
        '<div class="track-card-top"><label><input id="en_' + idx + '" type="checkbox" /> <strong>' + label + "</strong></label>" +
        '<span class="badge">' + group + '</span>' +
        '<span class="badge" id="streamBadge_' + idx + '">0:a:' + streamIdx +
        (streamCount ? " / " + streamCount : "") + '</span>' +
        '<span class="badge" id="count_' + idx + '">Silences: —</span></div>' +
        '<div class="track-card-controls">' +
        '<label>Stream<select id="stream_' + idx + '">' + buildStreamOptionsHtml(streamCount, streamIdx) + "</select></label>" +
        '<label>Mode<select id="mode_' + idx +
        '"><option value="auto" selected>Auto</option><option value="manual">Manual dB</option></select></label>' +
        '<label>Manual dB<input id="manual_' + idx + '" type="number" value="-40" step="1" /></label></div>' +
        '<p class="meta">' + String(t.name || label) + " · clips=" + String(t.clipCount || 0) + "</p>";
      trackListEl.appendChild(card);
      (function (trackIndex) {
        var sel = document.getElementById("stream_" + trackIndex);
        if (!sel) return;
        sel.addEventListener("change", function () {
          var v = Number(sel.value);
          if (isNaN(v) || v < 0) v = 0;
          applyStreamToClips(trackIndex, v, "user");
          var badge = document.getElementById("streamBadge_" + trackIndex);
          var clipNow = pickClip((sequenceCache && sequenceCache.audioClips) || [], trackIndex);
          var sc = clipNow ? streamCountForPath(clipNow.mediaPath) : 0;
          if (badge) badge.textContent = "0:a:" + v + (sc ? " / " + sc : "");
          log("A" + (trackIndex + 1) + " stream override -> 0:a:" + v + (sc ? " (of " + sc + " streams)" : ""));
        });
      })(idx);
    }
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
  /**
   * Premiere unset In/Out sentinel is ~-400000. Treat as 0 for exportStartSec / scopeIn base.
   */
  function sanitizeSeqTimeSec(sec) {
    var n = Number(sec);
    if (!Number.isFinite(n) || n < 0 || n <= -399999) return 0;
    return n;
  }
  function mapExportSilenceToTimeline(sourceRanges, exportStartSec) {
    var mapped = [], off = Math.max(0, Number(exportStartSec) || 0), i;
    if (!Number.isFinite(off) || off < 0 || off <= -399999) off = 0;
    off = Math.max(0, off);
    for (i = 0; i < (sourceRanges || []).length; i++) {
      var s = off + Number(sourceRanges[i].start), e = off + Number(sourceRanges[i].end);
      if (!isNaN(s) && !isNaN(e) && e > s && s >= 0) mapped.push({ start: s, end: e });
    }
    return mapped;
  }
  function makeSoloWavPath(trackIndex) {
    var nr = nodeRequire();
    if (!nr) return "";
    try {
      var path = nr("path"), os = nr("os");
      return path.join(os.tmpdir(), "mazari_solo_A" + (Number(trackIndex) + 1) + "_" + Date.now() + ".wav");
    } catch (e) { return ""; }
  }
  function cleanupTempFiles(paths) {
    var nr = nodeRequire();
    if (!nr || !paths || !paths.length) return;
    var fs;
    try { fs = nr("fs"); } catch (e) { return; }
    var i;
    for (i = 0; i < paths.length; i++) {
      try { if (paths[i] && fs.existsSync(paths[i])) fs.unlinkSync(paths[i]); } catch (e2) {}
    }
  }
  function wavFileUsable(wavPath) {
    var nr = nodeRequire();
    if (!nr || !wavPath) return false;
    try {
      var fs = nr("fs"), st = fs.statSync(wavPath);
      return !!(st && st.isFile() && st.size >= 44);
    } catch (e) { return false; }
  }
  /**
   * Primary timeline-truth path: solo-mute + exportAsMediaDirect mono 16k WAV.
   * Returns { ok, path, inSec, message }. Never throws.
   */
  async function tryRenderSoloTrackWav(trackIndex, inSec, outSec) {
    var wavPath = makeSoloWavPath(trackIndex);
    if (!wavPath) return { ok: false, path: "", inSec: 0, message: "tmpdir unavailable" };
    var inArg = (inSec === null || inSec === undefined || isNaN(Number(inSec))) ? "null" : String(Number(inSec));
    var outArg = (outSec === null || outSec === undefined || isNaN(Number(outSec))) ? "null" : String(Number(outSec));
    var expr = 'renderSoloTrackWav(' + Number(trackIndex) + ',"' + esc(wavPath.replace(/\\/g, "/")) + '",' + inArg + "," + outArg + ")";
    try {
      var raw = parseHost(await evalHost(expr, 600000));
      if (raw.timeout) return { ok: false, path: wavPath, inSec: Number(inSec) || 0, message: raw.message || "render timeout" };
      if (!raw.ok) return { ok: false, path: wavPath, inSec: Number(inSec) || 0, message: raw.message || "render failed" };
      if (!wavFileUsable(wavPath)) {
        return { ok: false, path: wavPath, inSec: Number(inSec) || 0, message: "exported WAV missing or empty" };
      }
      var scopedIn = raw.data && raw.data.inSec != null ? Number(raw.data.inSec) : (Number(inSec) || 0);
      if (isNaN(scopedIn)) scopedIn = 0;
      return { ok: true, path: wavPath, inSec: scopedIn, message: raw.message || "ok", bytes: raw.data && raw.data.bytes };
    } catch (e) {
      return { ok: false, path: wavPath, inSec: Number(inSec) || 0, message: String(e && e.message ? e.message : e) };
    }
  }
  async function analyzeTrackPasses(label, mediaPath, streamIndex, clip, timelineTruth, exportStartSec, ui, minSilenceSec, talkSec, ji, durSec, makeTrackPassProgress, minTimeBetweenCuts) {
    var p20 = null, p80 = null, thresh, sourceRanges, mapped, rmsSamples = [];
    if (ui.mode === "manual") {
      thresh = ui.manualDb; if (isNaN(thresh)) thresh = -40;
      log(label + " Manual threshold=" + thresh + "dB (skip Pass A; Ex falls back without RMS)");
    } else {
      log(label + " Pass A (astats) start…");
      rmsSamples = await runAstats(mediaPath, streamIndex, makeTrackPassProgress(ji, "Analyzing " + label + " Pass A (astats)...", 0, durSec));
      var adapted = computeAdaptiveThreshold(rmsSamples, -40);
      thresh = adapted.threshold; p20 = adapted.noiseFloor; p80 = adapted.speechLevel;
      log(label + " Pass A (astats) done · P20=" + (p20 == null ? "n/a" : p20) +
        " P80=" + (p80 == null ? "n/a" : p80) + " thresh=" + thresh + "dB");
      await yieldUi(20);
    }
    log(label + " Pass B (silencedetect) start @ " + thresh + "dB…");
    sourceRanges = await runSilenceDetect(
      mediaPath,
      streamIndex,
      thresh,
      minSilenceSec,
      makeTrackPassProgress(ji, "Analyzing " + label + " Pass B (silence)...", 1, durSec)
    );
    // Official Ex → map → Ek(El → Ep → El → Eq)
    sourceRanges = refineSilenceEdgesWithRms(sourceRanges, rmsSamples, thresh);
    if (timelineTruth) {
      mapped = mapExportSilenceToTimeline(sourceRanges, exportStartSec);
    } else {
      mapped = mapClipSilenceToTimeline(clip, sourceRanges);
    }
    mapped = filterMinSilence(mapped, minSilenceSec);           // El
    mapped = absorbShortTalk(mapped, talkSec);                  // Ep (floor 0.05)
    mapped = filterMinSilence(mapped, minSilenceSec);           // El again
    mapped = applyMinTimeBetweenCuts(mapped, minTimeBetweenCuts); // Eq optional
    mapped = mergeRanges(mapped);
    return { mapped: mapped, thresh: thresh, p20: p20, p80: p80 };
  }
  async function analyze() {
    if (!sequenceCache) throw new Error("Refresh sequence first.");
    var minSilenceSec = Math.max(0.05, numInput("minSilenceMs", 350) / 1000);
    var talkSec = Math.max(0, numInput("minTalkMs", 200) / 1000);
    var minTimeBetweenCuts = readMinTimeBetweenCuts();
    var tracks = sequenceCache.audioTracks || [], clips = sequenceCache.audioClips || [], ti;
    var jobs = [], path, ji, totalRanges = 0;
    var tempWavs = [];
    perTrackRanges = {};
    setProgress(5, "Starting audio analysis...", "active");
    for (ti = 0; ti < tracks.length; ti++) {
      var idx = Number(tracks[ti].index), ui = trackUi(idx);
      if (!ui.enabled) { setCount(idx, 0); continue; }
      var clip = pickClip(clips, idx);
      var label = "A" + (idx + 1);
      if (!clip || !clip.mediaPath) { log(label + ": skipped (no mediaPath)"); setCount(idx, 0); continue; }
      path = String(clip.mediaPath);
      jobs.push({ idx: idx, ui: ui, clip: clip, label: label, path: path });
    }
    if (!jobs.length) {
      setProgress(100, "Analysis complete · 0 silence ranges", "done");
      return perTrackRanges;
    }
    // Unset Premiere In/Out (~-400000) must not scope solo export or shift timeline-truth offsets
    var scopeInVal = sanitizeSeqTimeSec(sequenceCache.inPointSeconds);
    var seqOutRaw = Number(sequenceCache.outPointSeconds);
    var scopeIn = null, scopeOut = null;
    if (Number.isFinite(seqOutRaw) && seqOutRaw > scopeInVal && seqOutRaw < 399999) {
      scopeIn = scopeInVal;
      scopeOut = seqOutRaw;
    }
    var totalJobs = jobs.length || 1;
    function trackSpan(jobIndex) {
      var start = 10 + (jobIndex / totalJobs) * 80;
      var end = 10 + ((jobIndex + 1) / totalJobs) * 80;
      return { start: start, end: end };
    }
    // Pass A = first half of track span, Pass B = second half; FFmpeg time= interpolates within each half
    function makeTrackPassProgress(jobIndex, labelText, passHalf, durationSec) {
      var span = trackSpan(jobIndex);
      var halfW = (span.end - span.start) * 0.5;
      var base = span.start + (passHalf === 1 ? halfW : 0);
      return function (timeSec) {
        var frac = 0;
        if (durationSec > 0.25 && timeSec != null && !isNaN(timeSec)) {
          frac = timeSec / durationSec;
          if (frac < 0) frac = 0;
          if (frac > 0.99) frac = 0.99;
        }
        var pct = Math.floor(base + halfW * frac);
        if (pct < 10) pct = 10;
        if (pct > 90) pct = 90;
        setProgress(pct, labelText, "active");
      };
    }
    try {
      await loadHost();
      for (ji = 0; ji < jobs.length; ji++) {
        var job = jobs[ji];
        idx = job.idx; ui = job.ui; clip = job.clip; label = job.label;
        var streamIndex = Number(ui.streamIndex);
        if (isNaN(streamIndex) || streamIndex < 0) streamIndex = Number(clip.sourceAudioStreamIndex);
        if (isNaN(streamIndex) || streamIndex < 0) streamIndex = 0;
        applyStreamToClips(idx, streamIndex);
        var sc = streamCountForPath(clip.mediaPath);
        var durSec = clipAnalyzeDurationSec(clip);
        if (scopeIn !== null && scopeOut !== null) durSec = Math.max(0.01, scopeOut - scopeIn);
        var span0 = trackSpan(ji);
        setProgress(Math.floor(span0.start), "Analyzing " + label + " (" + (ji + 1) + "/" + totalJobs + ")...", "active");
        log("Queued " + label + " · preferring timeline-truth solo WAV, fallback 0:a:" + streamIndex +
          (sc ? " (of " + sc + " streams)" : "") + " · " + clip.mediaPath);
        await yieldUi(20);

        var analyzePath = clip.mediaPath;
        var analyzeStream = streamIndex;
        var timelineTruth = false;
        var exportStartSec = 0;
        setProgress(Math.floor(span0.start), "Rendering solo WAV for " + label + "...", "active");
        var solo = await tryRenderSoloTrackWav(idx, scopeIn, scopeOut);
        if (solo.path) tempWavs.push(solo.path);
        if (solo.ok) {
          analyzePath = solo.path;
          analyzeStream = 0;
          timelineTruth = true;
          exportStartSec = sanitizeSeqTimeSec(solo.inSec);
          log(label + " timeline-truth solo WAV OK · " + solo.path +
            (solo.bytes != null ? (" · " + solo.bytes + " bytes") : "") +
            " · exportStartSec=" + exportStartSec);
        } else {
          log(label + " solo WAV unavailable → fallback -map 0:a:" + streamIndex + " (" + (solo.message || "fail") + ")");
        }
        await yieldUi(20);

        var passResult = null;
        try {
          passResult = await analyzeTrackPasses(
            label, analyzePath, analyzeStream, clip, timelineTruth, exportStartSec,
            ui, minSilenceSec, talkSec, ji, durSec, makeTrackPassProgress, minTimeBetweenCuts
          );
        } catch (analErr) {
          if (timelineTruth) {
            log(label + " timeline-truth FFmpeg failed → fallback -map 0:a:" + streamIndex + " (" +
              String(analErr && analErr.message ? analErr.message : analErr) + ")");
            timelineTruth = false;
            analyzePath = clip.mediaPath;
            analyzeStream = streamIndex;
            exportStartSec = 0;
            passResult = await analyzeTrackPasses(
              label, analyzePath, analyzeStream, clip, false, 0,
              ui, minSilenceSec, talkSec, ji, clipAnalyzeDurationSec(clip), makeTrackPassProgress, minTimeBetweenCuts
            );
          } else {
            throw analErr;
          }
        }
        var mapped = passResult.mapped;
        perTrackRanges[String(idx)] = mapped;
        setCount(idx, mapped.length);
        totalRanges += mapped.length;
        setProgress(
          Math.floor(span0.end > 90 ? 90 : span0.end),
          "Analyzed " + (ji + 1) + "/" + totalJobs + " tracks · " + label,
          "active"
        );
        log(label + " Pass B (silencedetect) done · silences=" + mapped.length +
          " · mode=" + (timelineTruth ? "timeline-truth" : "source-map"));
        var sample = mapped.slice(0, 3).map(function (r) {
          return "[" + r.start.toFixed(3) + ", " + r.end.toFixed(3) + "]";
        }).join(", ");
        log(label + " stream=" + analyzeStream +
          " inPoint=" + Number(clip.inPointSeconds || 0).toFixed(3) +
          " P20=" + (passResult.p20 == null ? "n/a" : passResult.p20) +
          " P80=" + (passResult.p80 == null ? "n/a" : passResult.p80) +
          " thresh=" + passResult.thresh + "dB sample=" + (sample || "(none)"));
        await yieldUi(20);
      }
      setProgress(100, "Analysis complete · " + totalRanges + " silence ranges", "done");
      return perTrackRanges;
    } finally {
      cleanupTempFiles(tempWavs);
    }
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
      sequenceCache = result.data; perTrackRanges = {};
      // Keep activeBackupId across refresh so Revert/Done stay available after cut.
      setActionButtons({ cut: false, revert: hasActiveBackup(), done: hasActiveBackup() });
      renderMeta(result.data);
      setStatus("pending", "Probing media streams…");
      setProgress(25, "Probing audio streams (0/?)...", "active");
      await enrichSequenceStreams(sequenceCache);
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
  async function onAnalyze() {
    if (btnAnalyze) btnAnalyze.disabled = true;
    setStatus("pending", "Analyzing…");
    setProgress(5, "Starting audio analysis...", "active");
    log("Analyze start (no timeline edits).");
    // Yield so CEP panel repaints before first FFmpeg spawn.
    await yieldUi(20);
    try {
      resolveFfmpeg();
      await yieldUi(20);
      await analyze();
      setStatus("ok", "Analyze complete");
      log("perTrackRanges keys: " + Object.keys(perTrackRanges).join(", "));
      setActionButtons({ cut: hasAnyRanges(perTrackRanges), revert: hasActiveBackup(), done: hasActiveBackup() });
      playNotificationSound("success");
    } catch (e) {
      setProgress(currentProgressPct || 0, "Analyze failed", "error");
      setStatus("error", "Analyze failed"); log(String(e && e.message ? e.message : e));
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
    setStatus("pending", "Creating backup + cutting…");
    setProgress(5, "Creating revert snapshot...", "active");
    try {
      await loadHost();
      log("Creating revert snapshot before Auto-Cut…");
      var snapRaw = parseHost(await evalHost("createRevertSnapshot()", TIMEOUT_HEAVY_MS));
      if (snapRaw.timeout) throw new Error(snapRaw.message || "createRevertSnapshot timed out");
      if (!snapRaw.ok || !snapRaw.data) throw new Error(snapRaw.message || "createRevertSnapshot failed");
      setBackupState(snapRaw.data);
      if (!activeBackupId) throw new Error("createRevertSnapshot did not return backupId");
      log("Backup ready · id=" + activeBackupId +
        " · name=" + (revertSnapshot.backupName || "(unnamed)") +
        " · original=\"" + (revertSnapshot.originalName || "Sequence") + "\"");
      setProgress(10, "Cutting timeline...", "active");
      var enabled = enabledTrackIndexes();
      // Re-check after snapshot in case UI changed
      conflicts = linkedGroupConflicts(enabled);
      if (conflicts.length) {
        throw new Error("Duplicate linked-group tracks still enabled — aborting cut.");
      }
      var params = {
        perTrackRanges: perTrackRanges,
        enabledTracks: enabled,
        marginBeforeSec: Math.max(0, numInput("marginBeforeMs", 80) / 1000),
        marginAfterSec: Math.max(0, numInput("marginAfterMs", 80) / 1000),
        minSilenceSec: Math.max(0.05, numInput("minSilenceMs", 350) / 1000),
        silenceMode: "keepSpaces",
        perTrackIndependent: enabled.length > 1,
        cutLinkedItems: true,
        clearInOut: true,
        // Official Stage-4 1:1 default: linked V+A only (no sibling-A media-overlap)
        cutSiblingAudio: false
      };
      var raw = await evalHost('runAutoCut("' + esc(JSON.stringify(params)) + '")', TIMEOUT_HEAVY_MS);
      var result = parseHost(raw);
      if (result.timeout) throw new Error(result.message || "runAutoCut timed out");
      log(result.message || "runAutoCut finished");
      if (result.data && result.data.postCutRestoreMessage) {
        log(result.data.postCutRestoreMessage);
      } else if (result.data && result.data.postCutRestore) {
        var pcr = result.data.postCutRestore;
        log("Post-cut state restored: locks=" + (pcr.locks ? "restored" : "skipped") +
          ", syncLocks=" + (pcr.syncLocks ? "restored" : "skipped") +
          ", relinkedSegments=" + (pcr.relinkedSegments || 0));
      }
      if (result.data && result.data.trackSummaries) {
        var i, j;
        for (i = 0; i < result.data.trackSummaries.length; i++) {
          var ts = result.data.trackSummaries[i];
          var isoV = (ts.isolatedVideoTracks || []).map(function (v) { return "V" + (Number(v) + 1); }).join(",");
          var isoA = (ts.isolatedAudioTracks || []).map(function (a) { return "A" + (Number(a) + 1); }).join(",");
          log(
            (ts.trackName || ts.trackLabel || ("A" + (ts.trackIndex + 1))) +
            " ranges=" + (ts.rangesProcessed != null ? ts.rangesProcessed : ts.regionsTotal) +
            " razors=" + (ts.razorsApplied || 0) +
            " lifted=" + (ts.clipsLifted || 0) +
            " cut=" + ts.regionsCut + "/" + ts.regionsTotal +
            " isoV=[" + isoV + "] isoA=[" + isoA + "]" +
            " group=" + ((ts.linkedLabels && ts.linkedLabels.length) ? ts.linkedLabels.join("+") : "(solo)")
          );
          if (ts.errors && ts.errors.length) {
            for (j = 0; j < ts.errors.length; j++) log("  ERR " + String(ts.errors[j]));
          } else if (ts.error) {
            log("  ERR " + String(ts.error));
          }
        }
      }
      if (result.data && result.data.errors && result.data.errors.length) {
        log("runAutoCut errors: " + result.data.errors.length);
      }
      if (!result.ok) throw new Error(result.message || "runAutoCut failed");
      setProgress(95, "Restoring track locks & sync locks...", "active");
      await yieldUi(30);
      setProgress(100, "Auto-Cut complete", "done");
      setStatus("ok", "Auto-Cut complete");
      log("Revert (Undo) and Done enabled · activeBackupId=" + activeBackupId);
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
    setStatus("pending", "Connecting…"); log("Panel boot.");
    setProgress(5, "Connecting to Premiere...", "active");
    setActionButtons({ cut: false, revert: false, done: false });
    try {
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
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
