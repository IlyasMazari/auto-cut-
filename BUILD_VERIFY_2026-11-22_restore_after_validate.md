# Build / Fix Verification — Full Timeline Restore After Validate (Before Cut Points)

**Date:** 2026-11-22  

## Protected (untouched)
| Backup | Status |
|---|---|
| `_backup_v2_stable` | Untouched |
| `_backup_pre_prelink_2026-11-22` | Untouched |
| `مزاري اوتوكات_backup_v1_stable` | Untouched |
| `_backup_vl_stable` | Not present as a separate folder |

---

## Timing change

**Sequence now:**
1. **`mazCaptureTimelineState`** — before any Validate mute isolation (mute/solo/lock/sync/target/linkedSelection + clip-link maps).
2. Per-track Validate mute → render → per-track unmute → mono analysis (unchanged).
3. **`mazRestoreTimelineState`** — immediately when analysis finishes (`validate()` `finally`), **strictly before** Cut / Stage 4 cut-point placement.
4. Stage 4/5 keep existing post-razor/post-delete restore + fast safety relink (no heavy section loops).

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData `host\index.jsx` | **Match** `2E371C1A60CA…169A07` |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `node --check` renderer/preload/rpcClient | **OK** |
| AppData `client\main.js` heavy-script list | includes new host APIs |
| `npm run build` | **exit 0** |
| Packaged asar | contains `mazCaptureTimelineState`, `mazRestoreTimelineState`, `before cut points` |

---

## How to pick up
1. Quit Mazari AutoCut.exe.
2. Reopen Premiere **Window → Extensions → Mazari AutoCut**.
3. After Validate, log should show `Pre-analysis timeline state captured` then `Full timeline restored before cut points`.
4. Only then enable/run Cut (Stage 4/5).
