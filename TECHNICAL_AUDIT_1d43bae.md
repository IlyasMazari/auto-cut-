# Mazari AutoCut — End-to-End Technical Audit (baseline `1d43bae`)раство
**Target:** `C:\Users\yasmz\OneDrive\Desktop\Mazari-AutoCut-Standalone`  
**Commit:** `1d43bae358181b662491d9e9df8214b3ca3a9eb6` — *Fix: accurately count bin children before deleteSequence so `_AutoCut_Backups` deletes cleanly*  
**Method:** Source-first static analysis of the Electron + ExtendScript tree; REA `analyze_javascript_application` corroboration on `main.js` / `preload.js` / `lib/rpcClient.js` / `renderer/app.js` / `app.js` (Evidence `ev_92d075e0a56fa2a4c9548d88f17aef119a95492ccad62cbb6e700d5675fb9450`); installed CEP bridge at `%APPDATA%\Adobe\CEP\extensions\com.mazari.autocut`. No Premiere runtime observation.  
**Confidence labels:** *observed* = read from source/bytes; *derived* = computed from observations; *inferred* = engineering judgment.

---

## Executive summary

Mazari AutoCut is a **two-process system**:

1. **Electron desktop UI** (`Mazari AutoCut.exe`) runs FFmpeg silence analysis and drives the UX (Refresh → Analyze → Run Auto-Cut → Revert / Done).
2. **Headless CEP panel** (`com.mazari.autocut`) loads stable ES3 `host/index.jsx` into Premiere and proxies file-based RPC from Electron → `cs.evalScript` → QE razor/Lift on the active sequence.

Cutting is **in-place** (never XML round-trip). Safety is a **sequence clone** (`__AutoCut_Backup_*`) moved into `_AutoCut_Backups`. Revert is a **sequence switch + rename** (not clip undo). Done deletes only lightweight backups and **defers** heavy `__AutoCut_Trash_*` GC.

The design works well for the intended multi-mic / OBS dual-mono / linked A+V workflow, but several assumptions (longest-clip-only analysis, full-file FFmpeg passes, track-order stream ranking, media-overlap group expansion, V1 special-case isolation, disabled post-cut relink) make behavior fragile across arbitrary track layouts, codecs, and sequence states.

---

## 1. Step-by-step execution & architecture

### 1.1 Process topology (observed)

```
Premiere Pro
  └─ CEP extension com.mazari.autocut
       ├─ client/main.js  (RPC poller + launcher)
       └─ host/index.jsx  (ES3 cutter: getSequenceInfo, runAutoCut, …)
              ▲ cs.evalScript / CSXSEvent progress
              │
%TEMP%/mazari_cep_rpc/{requests,responses,progress.json}
              │
Electron main.js ← ipc ← preload.js ← renderer/app.js
              │
         bin/ffmpeg.exe  (astats + silencedetect + probe)
```

| Layer | Path | Role |
|-------|------|------|
| Electron main | `main.js` | Window, IPC, real `child_process.spawn`, FFmpeg resolve, progress poll |
| Preload bridge | `preload.js` | `premiereBridge`, plain-object spawn proxy (survives `contextBridge`), `cepNodeRequire` |
| RPC client | `lib/rpcClient.js` | Write request JSON, poll response, timeout tiers |
| UI / engine | `renderer/app.js` (= root `app.js`) | Sequence cache, probe, analyze, cut/revert/done orchestration |
| CEP bridge | AppData `client/main.js` | Load host, launch exe, poll RPC, indefinite wait on heavy ops |
| Host cutter | `host/index.jsx` | Premiere DOM + QE mutation |

REA note: directory analysis parsed the five selected Electron sources completely (`parsed_javascript_files: 5`); Electron IPC pairing stayed partial because dynamic channel names (`proc:stdout:` + id) are unresolved at static analysis time — *derived* from `ev_92d075…` limitations.

### 1.2 Panel / app boot sequence (observed)

**CEP boot** (`client/main.js`):

1. Ensure `%TEMP%\mazari_cep_rpc\{requests,responses}`.
2. `cs.addEventListener("com.mazari.autocut.progress", …)` → write `progress.json`.
3. Start `fs.watch` + 250 ms poll on `requests/`.
4. `$.evalFile(host/json2.jsx)` then `$.evalFile(host/index.jsx)`.
5. `ping()` (5 s).
6. Spawn packaged `dist\win-unpacked\Mazari AutoCut.exe` (or `dist-rebuild`, or electron-dev).

**Electron boot** (`main.js` + `renderer/app.js` `init`):

1. Single-instance lock; create BrowserWindow with preload; load `renderer/index.html`.
2. Progress watcher every 200 ms → `premiere:progress`.
3. Renderer: `loadHost(TIMEOUT_PING_MS)` (bridge ping), then `refreshSequence()` → `getSequenceInfo` + media probe + track UI.

Standalone `loadHost` does **not** eval ExtendScript files itself — it only requires a live RPC bridge; the CEP panel owns host loading (*observed*).

### 1.3 RPC bridge contract (observed)

**Request** (`lib/rpcClient.js` → `requests/<id>.json`):

```json
{
  "id": "…",
  "script": "runAutoCut(\"{…}\")",
  "timeoutMs": 600000,
  "cepWaitIndefinitely": true,
  "createdAt": 0
}
```

**Response** (`responses/<id>.json`): `{ id, result, createdAt }` where `result` is the raw host string (usually `HostJSON` payload).

**Timeout tiers** (mirrored in preload + rpcClient + renderer):

| Class | Scripts | Client wait | CEP wait |
|-------|---------|-------------|----------|
| Ping | `ping()` | 5 000 ms | 5 000 ms |
| Standard | other | ≥ 120 000 ms | request timeout |
| Heavy | `runAutoCut`, `revertAutoCut`, `discardRevertSnapshot`, `createRevertSnapshot`, `sweepOrphanBackups`, `getSequenceInfo` | ≥ 600 000 ms | **0 = indefinite** when `cepWaitIndefinitely` / heavy |

Heavy requests are **not** deleted on Electron timeout (avoids racing Premiere callback). Non-heavy requests are cleaned up.

**Progress path:** host `mazEmitProgress` → PlugPlug `CSXSEvent` `com.mazari.autocut.progress` → CEP writes `progress.json` → Electron polls → renderer `setProgress`. Standalone also listens via `premiereBridge.onProgress` (*observed*).

### 1.4 FFmpeg / FFprobe probing (observed)

There is **no separate ffprobe binary**. Probing uses bundled `ffmpeg.exe`:

1. **Resolve** (`main.js` `resolveFfmpeg` / renderer `resolveFfmpeg`): `resources/bin/ffmpeg.exe` → local `bin/ffmpeg.exe` → PATH `ffmpeg`.
2. **Stream inventory:** `ffmpeg -hide_banner -i <media>` (exit 1 expected); parse `Stream #0:N: Audio:` from stderr (`parseAudioStreamsFromFfmpegInfo`).
3. **Dead-stream heuristics:** bitrate ≤ 8 kb/s **or** `volumedetect` mean ≤ −80 dB on a mid-file window (`-ss 15 -t 20`).
4. **Cache:** `probeCache` keyed by path + size + mtimeMs.
5. **Analysis maps:** always `-map 0:a:<streamIndex>` with filtergraph (never container stream index from `#0:N` file index unless it coincides with audio ordinal).

Spawn path is hardened for Electron: main uses real pipes; preload exposes **own-property** `on`/`kill` emitters because `contextBridge` strips EventEmitter prototypes (*observed* — `SESSION_STATUS.md` + `preload.js`).

### 1.5 Track → audio stream mapping (observed)

**Premiere track indices** are 0-based; UI labels are `A{n+1}` / `V{n+1}`.

**FFmpeg stream indices** are **audio-only ordinals** `0:a:0`, `0:a:1`, … (not file stream numbers `#0:1`).

#### Host assignment — `mazAssignStreams` / `mazProbeClipAudioStreamIndex`

1. Try Premiere properties / components / XMP for real embedded stream index (`premiere-probe`).
2. Else default `0` + `pending`.
3. Cluster overlapping clips that share `mediaPath` (union-find, ±0.25 s gap tolerance).
4. Rank by ascending **audio track index** within cluster → assign `0,1,2…` (`track-order`). Probed clips are never overwritten.

#### Renderer remapping — `remapClipsSkippingDeadStreams`

After FFmpeg probe, for each overlap cluster:

| Priority | Method | Behavior |
|----------|--------|----------|
| 1 | `user` | Dropdown override wins |
| 2 | `active-rank` | Rank among **non-dead** streams: track order → `activeIndexes[rank]` |
| 3 | `premiere-probe` | Host probed index |
| 4 | `track-order` | Blind rank |

Example intended for OBS dual-mono: A5→`0:a:0`, A6→`0:a:1` after skipping silent desktop tracks (*inferred* from log strings + remap logic).

#### Per-track selection (UI)

- Tracks are **never auto-checked** — 100% manual enable.
- Analyze/cut operate only on checked tracks.
- `linkedGroupConflicts` blocks cut if two checked audio tracks share the same linked-group badge (e.g. A5+A6 both enabled when linked together).

### 1.6 Locks, sync-locks, linked A/V (observed)

**Character group** — `mazCharGroup(seq, trackIdx)`:

1. Seed with selected audio track.
2. **Tier 1:** `clip.getLinkedItems()` → locate on video (exact then ticks) then audio.
3. **Tier 2 video:** if no V yet, media-path / projectItem.nodeId + timeline overlap.
4. **Tier 2 audio:** **always** add overlapping same-media sibling audio tracks (dual-mono / stereo pairs → e.g. V3+A1+A2).

**Pre-cut header snapshot** — `mazSnapHeaders`:

- Per-track: `wasLocked`, `wasSyncLocked` (unreadable → default **ON**), `targeted`.
- App-level linked selection via `app.isLinkedSelection` / property `ME.Linked Selection`.

**Isolate** — `mazIsolate` (isoA / isoV):

- Active group tracks: unlocked, targeted, **sync lock OFF**.
- Inactive tracks: locked, untargeted, sync OFF.
- **Special case:** inactive **V1** (`video` index 0) still locked/untargeted with sync OFF via an explicit branch (historical Premiere quirk).

**During cut:** `mazSetLinkedSel(false)` so razor/Lift do not cascade through Linked Selection.

**Post-cut restore:** `mazRestoreHeaders` restores locks / targets / sync / linked-selection. **`mazRelinkMatchingSegments` exists but is intentionally not called** (`relinkedSegments` forced to 0) to avoid timeline thrashing (*observed* comment in `runAutoCut` finally).

---

## 2. Audio & silence analysis (`astats` + `silencedetect`)

### 2.1 Pipeline per enabled track (observed)

```
pickClip(longest on track)
  → streamIndex from UI / clip.sourceAudioStreamIndex
  → Pass A (optional): highpass+lowpass + astats RMS → adaptive threshold
  → Pass B: same band + silencedetect → source-time ranges
  → mapClipSilenceToTimeline (in/out → sequence seconds)
  → absorbShortTalk (merge gaps < minTalk)
  → mergeRanges → perTrackRanges[trackIndex]
```

**Speech band:** `highpass=f=120,lowpass=f=4000` (`SPEECH_BAND`).

**Pass A — `astats`:**

- Filter: `…,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-`
- Incremental RMS parse (no multi-MB buffer) in `runFfmpeg` mode `astats`.
- Samples with `nan`/`inf` or `< -85` dB discarded.
- Adaptive threshold: need ≥ 8 samples; `thresh = min(P20+5, P80−7)` clamped to `[−48, −24]`; else fallback −40.

**Pass B — `silencedetect`:**

- `silencedetect=noise=<thresh>dB:d=<minSilenceSec>`
- Parse `silence_start` / `silence_end` pairs from stderr/stdout.

**Defaults (UI → seconds):**

| Control | Default | Use |
|---------|---------|-----|
| `minSilenceMs` | 350 | Min silence duration for detect + host filter |
| `minTalkMs` | 200 | Absorb short speech islands between silences |
| `marginBeforeMs` | 80 | Host: shrink silence **end** (pad speech after) |
| `marginAfterMs` | 80 | Host: shrink silence **start** (pad speech before) |
| Manual dB | −40 | Skip Pass A when mode=manual |

### 2.2 Source → timeline mapping (observed)

`mapClipSilenceToTimeline`:

```
seqStart = clipStart + (max(silenceStart, inPoint) − inPoint)
seqEnd   = clipStart + (min(silenceEnd, outPoint) − inPoint)
```

Assumes silence timestamps are **source media timeline** (FFmpeg decode clock from file start), and Premiere `inPoint`/`outPoint` are in the same domain (*inferred* — correct for typical imported clips; fragile for speed changes / nested sequences / reverse).

### 2.3 Critical analysis scope assumption (observed + inferred)

`runAstats` / `runSilenceDetect` open the **entire media file** with `-map 0:a:N` and **no `-ss`/`-to` clip window**. Only after detection are ranges clipped to the chosen clip’s in/out.

Consequences:

- Long source media → slow analyzes even for short timeline instances.
- Threshold adapts to **whole-file** loudness, not the timeline segment (noisy intros/outros skew P20/P80).
- Only the **longest** clip on a track is analyzed (`pickClip`); shorter clips on the same track contribute **zero** ranges.

### 2.4 Host re-application of ranges — `mazPrepareRanges` (observed)

For each silence `{start,end}`:

1. `s = start + marginAfterSec`, `e = end − marginBeforeSec` (margins **eat into** silence to protect speech edges).
2. Clamp to `[0, seqDur]`.
3. Merge overlaps; drop if duration `< minSilenceSec`.
4. Sort **descending by start** (cut from end → start so earlier lifts don’t shift later times — correct for Lift that leaves gaps).

`silenceMode` is forced to `keepSpaces` whenever multi-track / `perTrackIndependent` — there is **no close-gaps / ripple** implementation in this baseline (*observed*).

---

## 3. Cutting & timeline mutation mechanics

### 3.1 `onCut` orchestration (renderer, observed)

1. Reject empty `perTrackRanges`.
2. Reject linked-group conflicts among checked tracks.
3. `createRevertSnapshot()` → store `backupId` / `originalName` / …
4. Build params JSON → `runAutoCut("<escaped json>")`.
5. Log per-track `isoV` / `isoA` / razors / lifted / errors.
6. Enable Revert + Done.

### 3.2 Snapshot — `createRevertSnapshot` (observed)

1. `mazPurgeAutoCutDebris()` (old backups + trash + empty bins).
2. Reject if active seq already backup/trash.
3. `sequence.clone()`; locate new sequence by ID delta.
4. Rename to `__AutoCut_Backup_<stamp>`.
5. Move project item into `_AutoCut_Backups` bin.
6. Close backup timeline tab if it stole focus; re-open original.

### 3.3 `runAutoCut` core loop (observed)

For each enabled track with prepared ranges:

1. `group = mazCharGroup(seq, trackIdx)` → isoA / isoV sets.
2. Record `wasLinked` (informational; relink later skipped).
3. `mazIsolate(seq, qeSeq, group.audio, group.video)`.
4. For each silence window (end→start):
   - `mazRazorTracks` at start and end on **all** group A/V tracks.
   - `mazLiftWindow`: QE find clips fully inside `[start−0.05, end+0.05]` → `item.remove(false,false)` (Lift semantics: leave gap).
5. Finally: restore headers; clear clip selection; **do not relink**.

**Razor formats tried:** SMPTE `HH:MM:SS:FF`, ticks string, drop-frame `;` variant. Failure on all formats for a cut point with zero successful track razors throws.

**Lift tolerance:** 50 ms; two passes if first removes nothing. Clips that only **partially** overlap the window are **not** lifted (depends on razor having created exactly bounded children).

### 3.4 Revert — `revertAutoCut` (observed)

Designed for **instant** restore (<500 ms goal):

1. Find backup by id/name.
2. `openSequence(backup)` / set active.
3. Rename backup → `originalName`.
4. Rename cut sequence → `__AutoCut_Trash_<stamp>`; move into `_AutoCut_Backups`.
5. **No** `deleteSequence` on the cut (deferred GC).

Renderer then clears backup state and `refreshSequence`.

### 3.5 Done — `discardRevertSnapshot` (observed)

- Deletes only `__AutoCut_Backup_*` via `mazPurgeAutoCutBackupsOnly`.
- Pre-counts bin children **before** `deleteSequence` (fix of `1d43bae`) so empty `_AutoCut_Backups` can be `deleteBin`’d even when Premiere’s `numItems` goes stale.
- **Never** deletes `__AutoCut_Trash_*` on Done (keeps Done fast).
- Trash purged on next `createRevertSnapshot` or `sweepOrphanBackups` (Refresh / boot).

Renderer treats `removed=0` as soft success (backup already gone).

### 3.6 Why a “clean-looking” cut can still be fragile (inferred from mechanics)

Even when the UI shows ideal silence counts and iso labels:

- Isolation may have locked unrelated tracks that stay locked if restore fails mid-way.
- Linked A/V may be **unlinked** after razors; visual sync remains only because gaps match — later manual slips diverge.
- Sibling audio included via media-overlap may cut game audio that should stay continuous.
- Lift miss (`lifted=0`) logs an error but other windows may still succeed → partial cut with `ok` if `deletedCount > 0`.
- Backup exists even if cut partially failed — Revert still available.

---

## 4. Edge cases, fragile assumptions & evolution plan

### 4.1 Assumption catalog

| # | Assumption | Breaks when | Severity |
|---|------------|-------------|----------|
| A1 | `0:a:N` ordinal == Premiere track-order rank among live streams | Multi-channel single stream (5.1), discrete vs stereo pair mismatch, muted but non-dead streams, wrong dead detection at −80 dB | High |
| A2 | Premiere XMP/property probe returns FFmpeg-compatible index | Property missing or channel-index vs stream-index confusion (`< 32` heuristic) | High |
| A3 | Longest clip on track represents the track | Multi-clip tracks, stacked takes, different media per clip | High |
| A4 | Full-file silence ≈ timeline silence after in/out map | Speed/rate changes, nested sequences, time remapping, reverse, subclips with odd in-points | High |
| A5 | Linked group + media-overlap siblings should all cut together | Dual-mono mic+desktop where desktop must stay; shared media reused on unrelated tracks | High |
| A6 | Track lock + sync-off isolation is sufficient for per-group Lift | QE/DOM API version drift; sync lock unreadable → snap defaults ON then restore ON while mid-edit expected OFF | Medium |
| A7 | Razor at TC/ticks/drop-frame will hit exact silence edges | Non-integer fps, DF vs NDF, tick rounding vs FFmpeg float times | Medium |
| A8 | Lift only fully-contained QE clips within ±50 ms | Razor missed a track → oversized clip → no lift; or sub-frame residual | Medium |
| A9 | Sequence clone is cheap & reliable undo | Huge sequences (clone time/disk); clone steals focus; ID detection fails | Medium |
| A10 | Done can ignore trash indefinitely | Project panel clutter; bin never empty; user deletes bin manually mid-session | Low–Med |
| A11 | CEP panel always open + path hardcodes Desktop standalone | Different install path; panel closed; RPC dir cleaned | High (ops) |
| A12 | Speech band 120–4000 Hz | Music beds, whisper, low male voice, SFX-only tracks | Medium |
| A13 | Adaptive thresh clamp [−48,−24] | Very quiet dialogue or loud constant beds | Medium |
| A14 | `keepSpaces` only (no ripple) | Users expecting close-up / ripple delete | Product |
| A15 | V1 special-case in isolate | Sequences where V1 is the mic cam and must stay editable while inactive in group — currently forced locked when not in group (normal); quirk is the dedicated branch | Low |
| A16 | Post-cut relink disabled | Users expect Linked Selection groups restored for future edits | Medium |
| A17 | Analyze uses one stream per track for whole track | Track with clip A then clip B from different files/streams | High |
| A18 | Conflict check uses UI linked badge from inspect-time links | Links change after Refresh; inspect used media-overlap expanding badge | Medium |

### 4.2 Track-index / multi-speaker scenarios

- **Non-contiguous tracks (A1, A4, A9):** mapping is index-based, not name-based — OK if user enables the right checkboxes; stream rank still uses numeric order within overlap cluster.
- **Same speaker split across tracks:** each enabled track analyzes independently; groups may double-cut shared video if both resolve to same V via overlap.
- **Unlinked multicam:** Tier-2 media overlap can falsely bind unrelated clips that share a file path (proxies / consolidated media).
- **Nested sequences / adjustment layers:** `getMediaPath` empty → analyze skip; cut group may be audio-only.

### 4.3 Codec / channel / sample-rate risks

- FFmpeg decode failure on exotic codecs → empty silence → no cut (safe) or wrong stream.
- **Stereo mic as one `0:a:0`:** dual-track dual-mono heuristic does not apply; both A tracks may map to `0:a:0` if only one audio stream exists (`active[min(rank,len-1)]` collapses).
- Sample-rate / channel layout only logged indirectly via probe detail string — never used to adjust thresholds.
- Variable frame rate media: fps from sequence timebase used for razor TC — mismatch with source VFR (*inferred*).

### 4.4 Actionable evolution plan

#### Phase 0 — Instrumentation & golden fixtures (1–2 weeks)

1. **Scenario matrix fixtures** (synthetic Premiere projects + media): mono, dual-mono OBS, stereo, 5.1, multi-clip track, nested seq, unlinked A/V, linked A/V, DF 29.97, 23.976, locked tracks, sync-lock on/off.
2. Log structured JSON per cut: group resolution method, stream method, razor success per track, lift counts, header restore diffs.
3. Host unit-ish harness: feed recorded `getSequenceInfo` JSON into pure JS ports of `mazAssignStreams` / `mazPrepareRanges` / conflict detection (no Premiere).

#### Phase 1 — Make analysis timeline-true (highest ROI)

1. **Per-clip jobs**, not per-track longest-clip: analyze every clip on enabled tracks; merge mapped ranges.
2. FFmpeg windowing: `-ss inPoint -to outPoint` (input seek) matching Premiere source; document failure modes for remapped clips.
3. Optional **sequence-mixdown probe** via Premiere audio export of isolated track (slow, accurate) as fallback when mediaPath missing / nested.
4. Persist adaptive stats per `(mediaPath, streamIndex, in, out)` cache key.

#### Phase 2 — Deterministic stream & group model

1. Introduce explicit **`TrackBinding` schema**:
   ```
   { trackIndex, mediaPath, streamIndex, streamMethod, groupId,
     audioPeers[], videoPeers[], groupMethod, userLockedStream: bool }
   ```
2. Replace silent media-overlap expansion with **policy**:
   - `strict-linked` (getLinkedItems only)
   - `linked+video-media` (current Tier-2 V only)
   - `linked+all-media` (current — default for OBS)
   - `solo` (selected A only, never auto V)
3. Stream mapping: prefer Premiere probe; else ffprobe channel layout; else user; **never** collapse distinct tracks onto one stream without UI warning.
4. Conflict UI: show group graph before cut; allow “cut audio only” / “include linked video” toggles per group.

#### Phase 3 — Harden mutation

1. Razor verification: re-scan QE for cut presence; retry with tick ±1 frame.
2. Lift verification: if `lifted==0`, attempt DOM `remove` on matching TrackItems; record residual.
3. Optional **relink pass** behind flag (restore `mazRelinkMatchingSegments` for groups with `wasLinked`).
4. Header restore: read-after-write verification of lock/sync; retry; surface failures in UI.
5. Remove or document V1 special-case; make isolate policy table-driven.

#### Phase 4 — Undo / GC reliability

1. Keep clone snapshots but add **operation journal** (ranges + group + params) for debugging.
2. Background trash GC with progress (don’t block Done); expose “Clean AutoCut debris” button.
3. Soften CEP path discovery (registry / env `MAZARI_AUTOCUT_ROOT`) instead of hardcoded Desktop paths.
4. Heartbeat file so Electron detects missing CEP panel before Analyze.

#### Phase 5 — Product correctness modes

1. Implement real `closeGaps` / ripple only for single-group cuts with explicit confirmation.
2. Per-track threshold + band presets (dialogue / music / SFX).
3. Dry-run mode: compute iso sets + ranges, razor nowhere, show preview markers via QE if available.

### 4.5 Suggested acceptance tests (rock-solid bar)

For each fixture: Refresh → Analyze → Cut → visual/QE assert gaps only on expected tracks → Revert restores clone → Done removes backup bin when empty → second Cut still works.

Must pass on: A1-only; A6+A7 dual-mono; V3+A3 linked; unlinked A+V same media; multi-clip A2; 5.1 source with user stream override; DF 29.97; nested seq skipped gracefully.

---

## 5. Evidence & method notes

| Kind | Reference |
|------|-----------|
| Observed source | `host/index.jsx`, `renderer/app.js`, `lib/rpcClient.js`, `main.js`, `preload.js`, CEP `client/main.js` at baseline / installed extension |
| REA JS graph summary | `ev_92d075e0a56fa2a4c9548d88f17aef119a95492ccad62cbb6e700d5675fb9450` (parent), view `ev_9eb0f2bbf892a89f236253d698f2fb4631afee19cc90cf48ce5b2a68405bc794` |
| Artifact digest (dir) | SHA-256 `b8b78a9f16337b088f578956c9afefa06e2f11757076accc421a8ece35e6099d` |
| Git | `1d43bae` |

**Not established:** live Premiere QE behavior per version, actual PlugPlug availability on all hosts, runtime timing of clone/delete on huge timelines, correctness of XMP stream indices vs FFmpeg for every codec.

**Skill routing note:** REA/Craft are strongest on shipped binaries/ASARs; this audit correctly prioritized the available source tree for architecture while using REA to corroborate the Electron JS surface. Craft session lost MCP connectivity before durable findings could be written back to a Craft project ledger.

---

## 6. Quick reference — host API surface

| Function | Purpose |
|----------|---------|
| `ping()` | Bridge health + active sequence name |
| `getSequenceInfo()` | Tracks, clips, links, probed streams, assign streams |
| `createRevertSnapshot()` | Clone + bin + purge debris |
| `runAutoCut(paramsJson)` | Isolate → razor → Lift → restore headers |
| `revertAutoCut(paramsJson)` | Switch to backup, trash cut seq |
| `discardRevertSnapshot(paramsJson)` | Done: delete backups only |
| `sweepOrphanBackups()` | Boot/Refresh: backups + trash + bins |

**Params consumed by `runAutoCut`:** `perTrackRanges`, `enabledTracks`, `marginBeforeSec`, `marginAfterSec`, `minSilenceSec`, `silenceMode`, `perTrackIndependent` (plus unused flags `cutLinkedItems`, `clearInOut` passed from renderer — *observed* in params object; no host reads found for those two keys in `runAutoCut`).

---

*End of audit.*
