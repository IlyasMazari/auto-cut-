# Build / Fix Verification — Live Margins B/A Pipeline

**Date:** 2026-11-22  

## Protected (untouched)
| Backup | Status |
|---|---|
| `_backup_v2_stable` | Untouched (hash ≠ live) |
| `_backup_pre_prelink_2026-11-22` | Untouched (hash ≠ live) |
| `مزاري اوتوكات_backup_v1_stable` | Untouched (hash ≠ live) |
| `_backup_vl_stable` | Not present as a separate folder |

---

## Audit finding

Validate baked B/A into `perTrackRanges` once, set `rangesFromValidate=true`, and Stage 4/5 always passed `marginBeforeSec/AfterSec=0`. Changing Margin Before/After **after Validate** had **no effect** on cut boundaries (stale bake).

## Fix

| Stage | Behavior |
|---|---|
| **Validate** | Stores **raw** silence in `perTrackRawRanges`; bakes live B/A into `perTrackRanges` for UI |
| **Settings change** | `marginBeforeMs` / `marginAfterMs` / `minSilenceMs` `change` → re-bake from raw |
| **Cut (Stage 4/5)** | Re-bake from raw with **live** B/A immediately before razor/delete; pass baked ranges + host apply `0` (no double-apply) |
| **Host** | Still zeros margins when `rangesFromValidate`; returns `marginInfo` (live / effective / sample ranges) for log verification |

Semantics unchanged: **A** shrinks silence start (`start+A`), **B** shrinks silence end (`end−B`).

Intact: Revert/Done, post-Validate full timeline restore, `perTrackRanges` scoping, frozen groups, Stage 4 no-one-by-one relink, Stage 5 fast safety early-out.

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData host | **Match** `0C5E69B503C06F…1CAAD634` |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `npm run build` | **exit 0** |
| Packaged asar `renderer/app.js` | contains `perTrackRawRanges` + `rebuildPerTrackRangesFromLiveMargins` |

---

## How to verify in UI log
1. Quit Mazari AutoCut.exe → reopen CEP panel.
2. Validate → log shows `raw=` / `cutRanges=` and `Margins live · B=… A=…`.
3. Change Margin Before/After → log shows re-bake sample ranges without re-Validate.
4. Cut → `Cut scope · margins B=… A=… (baked…)` and Stage 4/5 `margins · live B=… · hostEffective B=0.000`.
