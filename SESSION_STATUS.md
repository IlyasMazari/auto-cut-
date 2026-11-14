# Mazari AutoCut — Session Status

**Saved:** 2026-11-14  
**Architecture:** Standalone Electron `.exe` + headless CEP RPC bridge → stable ES3 `host/index.jsx` (in-place Premiere cutting, no XML import)

---

## Completed

1. **Clean reset to `v1.0-cep-stable`**
   - `مزاري اوتوكات` reset to tag/commit `090f3d7` (`v1.0-cep-stable`).
   - `host/index.jsx` identical to `Mazari_AutoCut_CEP_STABLE_BACKUP` and to `AppData\Roaming\Adobe\CEP\extensions\com.mazari.autocut` (hash prefix `D3482956694D5366`).
   - Backup folder was **not** modified.

2. **Standalone Electron app** (`Mazari-AutoCut-Standalone`)
   - Exact stable CEP UI: Refresh / Analyze / Run Auto-Cut / Revert / Done.
   - Same two-pass FFmpeg engine (`astats` + `silencedetect`) with bundled `bin/ffmpeg.exe` → packaged as `resources\bin\ffmpeg.exe`.
   - `window.premiereBridge.evalScript(...)` talks to Premiere via `%TEMP%\mazari_cep_rpc\` (requests/responses + progress).

3. **Permanent `child.stdout.on` fix**
   - Root cause: `contextBridge` strips EventEmitter / Buffer prototypes.
   - `preload.js`: `spawn` returns **plain object literals** with own `on` / `once` / `off` / `removeListener` / `kill`; stdout/stderr chunks are UTF-8 strings.
   - `main.js`: real `child_process.spawn` with `stdio: ['ignore','pipe','pipe']`, `windowsHide: true`, UTF-8 IPC forwarding, listener cleanup on close.
   - Smoke test passed: `typeof proc.stdout.on === "function"`, stderr/on/kill OK, chunk data received.

4. **Headless CEP bridge** (`مزاري اوتوكات` → deployed AppData extension)
   - Panel launches/focuses `dist\win-unpacked\Mazari AutoCut.exe` and proxies RPC → `cs.evalScript` → unchanged stable host cutters (`getSequenceInfo`, `createRevertSnapshot`, `runAutoCut`, `revertAutoCut`, `discardRevertSnapshot`, etc.).

5. **RPC timeout tiers for large timelines (Revert / Done)** — **2026-11-14**
   - Symptom: Revert/Done hit `evalScript timed out` ~50s while Premiere restored/deleted multi-track backups.
   - Tiers now applied in `preload.js`, `lib/rpcClient.js`, and `renderer/app.js`:
     - `ping()` → **5 000 ms**
     - Standard calls → **120 000 ms** (2 min)
     - Heavy ops (`runAutoCut`, `revertAutoCut`, `discardRevertSnapshot`, `createRevertSnapshot`, `sweepOrphanBackups`) → **600 000 ms** (10 min); explicit shorter values are auto-bumped to 10 min
   - CEP bridge (`مزاري اوتوكات\client\main.js`): for heavy / `cepWaitIndefinitely` requests, waits **indefinitely** for the Premiere callback — does **not** expire or delete the active request file while `cs.evalScript` is still running.
   - Deployed to `AppData\Roaming\Adobe\CEP\extensions\com.mazari.autocut\client\main.js`.

6. **Latest packaged build**
   - `dist\win-unpacked\Mazari AutoCut.exe` — rebuilt after timeout fix (see file timestamps on disk).
   - `dist\win-unpacked\resources\app.asar` — contains `TIMEOUT_HEAVY_MS = 600000` + `cepWaitIndefinitely`.

---

## Next step when resuming

1. Close any old `Mazari AutoCut.exe`, then open Premiere Pro with an active sequence.
2. **Window → Extensions → Mazari AutoCut** (reload/reopen the panel so the new CEP bridge is loaded).
3. Desktop UI: **Refresh → Analyze → Run Auto-Cut**, then test **Revert (Undo)** and **Done** on a large multi-track timeline — they should wait up to 10 minutes instead of timing out early.
4. If CEP still looks stale, close the panel fully and reopen it (CEP caches `client/main.js` until panel reload).
