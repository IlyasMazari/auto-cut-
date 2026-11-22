"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const RPC_ROOT = path.join(os.tmpdir(), "mazari_cep_rpc");
const REQ_DIR = path.join(RPC_ROOT, "requests");
const RES_DIR = path.join(RPC_ROOT, "responses");
const PROGRESS_FILE = path.join(RPC_ROOT, "progress.json");

function ensureDirs() {
  [RPC_ROOT, REQ_DIR, RES_DIR].forEach((d) => {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const TIMEOUT_PING_MS = 5000;
const TIMEOUT_STANDARD_MS = 120000;
const TIMEOUT_HEAVY_MS = 600000;

function isHeavyScript(script) {
  // Include getSequenceInfo/ping when callers pass HEAVY explicitly; pattern covers timeline ops.
  return /(?:^|[^\w])(?:runAutoCut|runAutoRazor|executeAlternatingSectionPlan|revertAutoCut|discardRevertSnapshot|createRevertSnapshot|sweepOrphanBackups|getSequenceInfo|mazPrepareTrackForRender|mazExportTrackAudioWav|mazRestoreTrackMuteStates|mazCaptureTimelineState|mazRestoreTimelineState|prepareTrackForRender|exportTrackAudioWav|restoreTrackMuteStates)\s*\(/i.test(
    String(script || "")
  );
}

function isPingScript(script) {
  return /^\s*ping\s*\(\s*\)\s*$/i.test(String(script || ""));
}

function resolveRpcTimeout(script, timeoutMs) {
  if (typeof timeoutMs === "number" && timeoutMs > 0) {
    if (isHeavyScript(script) && timeoutMs < TIMEOUT_HEAVY_MS) return TIMEOUT_HEAVY_MS;
    if (!isPingScript(script) && !isHeavyScript(script) && timeoutMs < TIMEOUT_STANDARD_MS) {
      return TIMEOUT_STANDARD_MS;
    }
    return timeoutMs;
  }
  if (isPingScript(script)) return TIMEOUT_PING_MS;
  if (isHeavyScript(script)) return TIMEOUT_HEAVY_MS;
  return TIMEOUT_STANDARD_MS;
}

/**
 * Send an ExtendScript expression to the CEP RPC bridge and wait for the result.
 * @param {string} script
 * @param {number} timeoutMs
 * @returns {Promise<string>} raw host response string
 */
async function evalScriptRemote(script, timeoutMs) {
  ensureDirs();
  const id = Date.now().toString(36) + "-" + crypto.randomBytes(4).toString("hex");
  const reqPath = path.join(REQ_DIR, id + ".json");
  const resPath = path.join(RES_DIR, id + ".json");
  const scriptStr = String(script || "");
  const ms = resolveRpcTimeout(scriptStr, timeoutMs);

  const payload = {
    id: id,
    script: scriptStr,
    timeoutMs: ms,
    // CEP must wait for Premiere callback; do not expire active evalScript.
    cepWaitIndefinitely: isHeavyScript(scriptStr),
    createdAt: Date.now()
  };
  fs.writeFileSync(reqPath, JSON.stringify(payload), "utf8");

  const deadline = Date.now() + ms + 5000;
  while (Date.now() < deadline) {
    if (fs.existsSync(resPath)) {
      try {
        const raw = fs.readFileSync(resPath, "utf8");
        const data = JSON.parse(raw);
        try { fs.unlinkSync(resPath); } catch (_) {}
        try { if (fs.existsSync(reqPath)) fs.unlinkSync(reqPath); } catch (_) {}
        if (data && Object.prototype.hasOwnProperty.call(data, "result")) {
          return data.result == null ? "" : String(data.result);
        }
        return raw;
      } catch (e) {
        // incomplete write — retry
      }
    }
    await sleep(80);
  }

  // Leave the request file in place if CEP is still executing a heavy op —
  // deleting it mid-flight can race with the Premiere callback write.
  if (!isHeavyScript(scriptStr)) {
    try { if (fs.existsSync(reqPath)) fs.unlinkSync(reqPath); } catch (_) {}
  }
  return JSON.stringify({
    ok: false,
    timeout: true,
    message: "CEP RPC timeout after " + ms + "ms — is the Mazari AutoCut panel open in Premiere?"
  });
}

function readProgress() {
  try {
    if (!fs.existsSync(PROGRESS_FILE)) return null;
    return JSON.parse(fs.readFileSync(PROGRESS_FILE, "utf8"));
  } catch (_) {
    return null;
  }
}

function rpcPaths() {
  return { root: RPC_ROOT, requests: REQ_DIR, responses: RES_DIR, progress: PROGRESS_FILE };
}

module.exports = {
  evalScriptRemote,
  readProgress,
  rpcPaths,
  ensureDirs,
  RPC_ROOT,
  PROGRESS_FILE
};
