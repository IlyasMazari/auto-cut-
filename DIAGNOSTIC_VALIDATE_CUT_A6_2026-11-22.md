# Mazari AutoCut Diagnostic Report — Validate / Cut / A6 (SULTAN)

**Date:** 2026-11-22  
**Mode:** Read-only inspection (no runtime files modified during this pass)  
**Targets inspected:**
- `C:\Users\yasmz\OneDrive\Desktop\Mazari-AutoCut-Standalone\`
- `%AppData%\Adobe\CEP\extensions\com.mazari.autocut\`
- Workspace backup `مزاري اوتوكات_backup_v1_stable` was **not** modified and was not used as the live runtime

---

## Executive verdict

| Question | Root cause (short) |
|---|---|
| 1. Analysis on source stream instead of mute→WAV→mono | **Stale packaged Electron app** (`dist\win-unpacked\resources\app.asar`, 2026-11-20) is what the CEP bridge launches. It still contains legacy **Analyze** (`Queued … 0:a:N` on `clip.mediaPath`). Current source `renderer\app.js` (2026-11-22) has Validate, but is **not** what the packaged `.exe` runs. |
| 2. Razor vs alternating delete | **Source** `onCut` does Stage 3 → `runAutoRazor` → `executeAlternatingSectionPlan`. **Packaged asar** still calls legacy `runAutoCut` (razor+lift in one host call). Host on AppData already has Stage 4/5 + legacy `runAutoCut`. |
| 3. A6 = 220 regions / 880 razors / 440 lifted; keys→5; Backup/LOAY | Track index **5 = A6**. ~220 silence windows × **2 razors** × **~2 linked tracks** ≈ **880** razors; ~220 deletes × **2 clips** lifted ≈ **440**. Backup naming comes from `createRevertSnapshot` (`__AutoCut_Backup_*`) while working sequence remains LOAY-named — UI/log can show both. |
| 4. Parity / ES3 | Standalone ↔ AppData `host\index.jsx` **identical** SHA-256; **ES3_OK**. Packaged UI **not** in parity with source. |

---

## 1. Why analysis hit the source stream

### What source code *intends* (Validate pipeline)

Current `renderer\app.js` (mtime **2026-11-22 03:20**) wires Analyze button → `onAnalyze` → `validate` → `validateTrack`:

1. `mazPrepareTrackForRender` — mute all audio except selected  
2. `mazExportTrackAudioWav` — Premiere `exportAsMediaDirect` → `%TEMP%\mazari_raw_render_*.wav`  
3. FFmpeg mono: `-ac 1 -ar 48000 -c:a pcm_s16le`  
4. `mazRestoreTrackMuteStates`  
5. `runAstats(monoPath, 0)` + `runSilenceDetect(monoPath, 0, …)` on the **mono file**, not `clip.mediaPath`

Relevant lines (`Mazari-AutoCut-Standalone\renderer\app.js`):

| Lines | Symbol / behavior |
|------:|---|
| 1049–1145 | `validateTrack` — mute → export → mono → unmute → astats/silence on `paths.monoPath` |
| 1162–1189 | `validate()` — loops enabled tracks; sets `rangesFromValidate = true` |
| 1266–1288 | `onAnalyze` — logs `Validate start (mute → render → unmute → mono → auto-threshold)` |
| 1112 / 1125–1127 | `runAstats` / `runSilenceDetect` called with **`paths.monoPath`, stream `0`** |
| 406–409 | `buildMappedArgs` still supports `-map 0:a:N` (used by helpers; Validate passes mono + `0`) |

Host helpers (`host\index.jsx`, same on AppData):

| Lines | Function |
|------:|---|
| 1128 | `mazPrepareTrackForRender` |
| 1211 | `mazExportTrackAudioWav` |
| 1263 | `mazRestoreTrackMuteStates` |

### What actually ran (observed mismatch)

CEP bridge launch preference (`%AppData%\…\client\main.js`):

| Lines | Behavior |
|------:|---|
| 76–89 | `resolveLaunchTarget`: **prefers** `dist\win-unpacked\Mazari AutoCut.exe` **before** electron-dev |
| 144+ | `spawnStandalone` launches that target |

Packaged artifact inspection (`dist\win-unpacked\resources\app.asar`, mtime **2026-11-20 07:18**):

| Probe | Packaged asar | Current source `renderer\app.js` |
|---|---|---|
| `validateTrack` | **absent** | present |
| `Validate start` | **absent** | present |
| `mazPrepareTrackForRender` (client call) | **absent** | present |
| `runAutoRazor` | **absent** | present |
| `executeAlternatingSectionPlan` | **absent** | present |
| `Analyze start` | **present** | replaced by Validate messaging |
| `Queued` + `0:a:` | **present** | still in code for mapping logs / legacy helpers |

**Conclusion for §1:** Runtime Electron UI is the **Nov 20 packaged build**, which still analyzes **source media** via `-i <mediaPath> -map 0:a:N` (legacy Analyze). The Nov 22 Validate pipeline exists only in **unpacked source** until `npm run build` refreshes `app.asar`. Meanwhile AppData **host** already has mute/export APIs — but the old UI never calls them.

---

## 2. How cut handled razor vs alternating removal

### Intended (current source `onCut`)

`renderer\app.js` **1291–1460**:

1. **Stage 3:** `createRevertSnapshot()` — require `backupId` / name  
2. **Stage 4:** `runAutoRazor(params)` with `cutMode: "razorOnly"`, `rangesFromValidate`  
3. **Stage 5:** `executeAlternatingSectionPlan(delParams)` — Delete/Keep from first-section classifier  

Margins: if `rangesFromValidate`, client sends `marginBeforeSec/AfterSec = 0` (already applied in Validate).

Host Stage 4 (`runAutoRazor`, **2011–**):

- `mazPrepareRanges` → `mazCollectBoundaryTimes` (start+end of each silence)  
- `mazCharGroup` → `mazIsolate` → `mazRazorTracks` only (**no** `mazLiftWindow`)  
- `finally`: `mazRestoreHeaders` + clear selection  

Host Stage 5 (`executeAlternatingSectionPlan`, **2269–**):

- Rebuild plan via `mazBuildAlternatingSectionPlan` (**2215**)  
- First section silence → Delete/Keep/Delete…; speech → Keep/Delete/Keep…  
- Delete sections: reverse-order `mazLiftWindow` on `mazCharGroup` A+V  
- Skip slivers `< minDeleteSec` (default 0.02 s)  
- `finally`: restore headers / Linked Selection  

### Legacy path still present (and what packaged UI still calls)

`runAutoCut` remains in host (after Stage 5). Packaged asar still invokes **`runAutoCut`** only — combined razor at silence start/end **plus** immediate lift per silence window, same `mazCharGroup` isolation.

### `perTrackRanges` / `rangesFromValidate` / links

| Artifact | Role |
|---|---|
| `perTrackRanges["5"]` | Silence windows for track index **5 (A6)** |
| `rangesFromValidate` | Source UI sets `true` after Validate; packaged Analyze never sets it → margins re-applied in host `mazPrepareRanges` if non-zero UI margins |
| `mazCharGroup` (host **406**) | Selected A + `getLinkedItems` + exact-tick media siblings → `isoA` / `isoV` for razor/lift |
| Linked video | Included in razor/lift via `group.video` |

---

## 3. Why A6 (SULTAN) → 220 regions, 880 razors, 440 lifted; keys→5; Backup / LOAY

### Track index → A6

- Premiere audio track index **5** → UI label **A6**  
- Log `perTrackRanges keys: 5` means **only A6** (or only that index) held silence data — consistent with a single enabled track (SULTAN on A6)

### Arithmetic that matches the counters

Assume ~**220** silence intervals after Analyze/Validate for A6, and `mazCharGroup(A6)` ≈ **2 tracks** (e.g. A6 + linked V, or A5+A6 dual-mono + V — if group size is 2 for razor counting):

| Operation | Formula | Result |
|---|---|---|
| Razor edges | 220 silences × **2** (start+end) | 440 boundary times |
| Razors applied (QE per track) | 440 × **2** isolated tracks | **880** |
| Lifted clips | ~220 Delete sections × **2** clips (A+V) | **440** |

This matches **either**:
- Packaged UI → legacy **`runAutoCut`** (2 razors + lift per silence × linked tracks), or  
- Source UI → Stage 4 (880 razors) + Stage 5 (~220 deletes → 440 lifts)

Given packaged asar lacks Stage 4/5 client calls, the **most likely live path** for that session was:

> **Old Electron Analyze (source `0:a:N` on SULTAN media)** → many short silences (220) → **`runAutoCut`** on AppData host with `mazCharGroup` expanding to linked V/A → 880 / 440.

Source-stream analysis on a talk track often yields **more fragmented** silence than a muted timeline mono bounce (gain/FX/mix differ), which helps explain the high region count.

### `AutoCut-Backup` vs `LOAY…`

`createRevertSnapshot` (host **1498**):

- Clones active sequence → renames clone `__AutoCut_Backup_<timestamp>`  
- Moves into `_AutoCut_Backups`  
- Re-opens **original** sequence (e.g. LOAY-named timeline)  

So Project panel can show **both** the working LOAY sequence and an `__AutoCut_Backup_*` sibling. Logs that juxtapose backup id/name with LOAY are expected after Stage 3 — not proof that cuts ran *on* the backup. (Host refuses snapshot if active name already starts with `__AutoCut_Backup_`.)

If focus accidentally stayed on a backup clone in an older/partial failure path, Refresh/Analyze would inventory that sequence; current `createRevertSnapshot` guards against cutting while a backup is active.

---

## 4. Exact paths, symbols, lines, ES3, hashes

### Host parity

| File | SHA-256 | Size | Lines |
|---|---|---:|---:|
| `Mazari-AutoCut-Standalone\host\index.jsx` | `D951C6A5A1D0F1EBDA629BF4499594539004A73BAF68A0E5E06C2248D6FAB436` | 116308 | 2620 |
| `%AppData%\Adobe\CEP\extensions\com.mazari.autocut\host\index.jsx` | **same** | 116308 | 2620 |

**Match: True**

### `es3-check-host.js`

```
ES3_OK …\Mazari-AutoCut-Standalone\host\index.jsx
ES3_OK …\AppData\…\com.mazari.autocut\host\index.jsx
```

Script: `Mazari-AutoCut-Standalone\scripts\es3-check-host.js`

### Symbol map (Standalone = AppData host lines)

| File | Line | Symbol |
|---|---:|---|
| `host\index.jsx` | 406 | `mazCharGroup` |
| `host\index.jsx` | 713 | `mazPrepareRanges` |
| `host\index.jsx` | 763 | `mazLiftWindow` |
| `host\index.jsx` | 1128 | `mazPrepareTrackForRender` |
| `host\index.jsx` | 1211 | `mazExportTrackAudioWav` |
| `host\index.jsx` | 1263 | `mazRestoreTrackMuteStates` |
| `host\index.jsx` | 1498 | `createRevertSnapshot` |
| `host\index.jsx` | 2011 | `runAutoRazor` |
| `host\index.jsx` | 2215 | `mazBuildAlternatingSectionPlan` |
| `host\index.jsx` | 2269 | `executeAlternatingSectionPlan` |
| `renderer\app.js` | 406 | `buildMappedArgs` |
| `renderer\app.js` | 949 / 964 | `runAstats` / `runSilenceDetect` |
| `renderer\app.js` | 998 | `allocValidatePaths` |
| `renderer\app.js` | 1049 | `validateTrack` |
| `renderer\app.js` | 1162 | `validate` |
| `renderer\app.js` | 1266 | `onAnalyze` |
| `renderer\app.js` | 1291 | `onCut` |
| `renderer\app.js` | 1463 / 1467 | `classifyFirstSection` / `buildAlternatingPlan` |
| `main.js` | 215 | `temp:allocValidatePaths` IPC |
| `preload.js` | 113 | `isHeavyScript` (includes Stage 4/5 + Validate host fns) |
| `preload.js` | 280–281 | `allocValidatePaths` bridge |
| `lib\rpcClient.js` | 27–29 | `isHeavyScript` (heavy tier 600000 ms / `cepWaitIndefinitely`) |
| AppData `client\main.js` | 76–89 | `resolveLaunchTarget` (packaged first) |
| AppData `client\main.js` | 92–94 | `isHeavyScript` (CEP side) |

### Timestamp skew (smoking gun)

| Artifact | LastWriteTime |
|---|---|
| `renderer\app.js` (Validate + Stage 4/5 client) | **2026-11-22 03:20** |
| `dist\win-unpacked\resources\app.asar` (what CEP launches) | **2026-11-20 07:18** |

---

## Recommended remediation (informational only — not applied here)

1. Rebuild packaged app: from `Mazari-AutoCut-Standalone`, run `npm run build` so `app.asar` embeds current `renderer\app.js` / `main.js` / `preload.js` / `lib\rpcClient.js`.  
2. Fully quit `Mazari AutoCut.exe`, reopen Premiere panel (reload CEP) so bridge launches the new build.  
3. Confirm logs show `Validate start (mute → render → unmute → mono…)` and **not** `Queued A6 -> 0:a:N · <source path>`.  
4. Re-test A6 with Validate then Cut; expect fewer/more timeline-true silence regions than source-stream Analyze.

---

## Scope confirmation

- No runtime application files were modified in this diagnostic pass.  
- `_backup_v1_stable` / workspace CEP backup sources were left untouched.  
- This report saved at:  
  `C:\Users\yasmz\OneDrive\Desktop\Mazari-AutoCut-Standalone\DIAGNOSTIC_VALIDATE_CUT_A6_2026-11-22.md`
