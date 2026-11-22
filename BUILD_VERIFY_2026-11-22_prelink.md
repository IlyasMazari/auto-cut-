# Build / Fix Verification — Prelink During Cut + Rollback Snapshot

**Date:** 2026-11-22  

## 0. Pre-edit rollback snapshot
| Item | Status |
|---|---|
| `_backup_pre_prelink_2026-11-22` | **Created** (Standalone host/renderer/lib/scripts + AppData host/client/CSXS/scripts + asar fingerprint) |
| Snapshot host hash (pre-change) | `FB191DE8029E…4330CF` |
| `_backup_v2_stable` | **Untouched** (0 files modified) |
| `مزاري اوتوكات_backup_v1_stable` | **Untouched** |
| `_backup_vl_stable` | Not present as a separate folder |

Restore tip: copy `Mazari-AutoCut-Standalone\host` + `renderer` (and AppData `host`) from `_backup_pre_prelink_2026-11-22` back over live trees.

---

## 1. Linking behavior change

**Before:** capture map → cut with linkedSelection OFF → post-op section-by-section `linkSelection` over every tick bucket.

**Now:**
1. Capture pre-cut link map.
2. **`mazEnsureGroupPrelinked`** once before Stage 4 razor / Stage 5 delete.
3. Keep **linkedSelection ON** during razor/delete so sections stay linked naturally.
4. Per-group + finally **`mazRelinkMatchingSegments`** is a **fast safety pass only** — early-outs via `mazGroupHasUnlinkedPairCandidate` when everything is already linked (no section-by-section thrash).

Revert/Done, timeline header restore, `perTrackRanges` scoping, frozen groups unchanged.

---

## 2. Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData host | **Match** `2E08BFDE5FFF…2B22E5` |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `node --check renderer/app.js` | **OK** |
| `npm run build` | **exit 0** |
| Packaged asar | contains `Stage 4 prelink`, `safetyRelinked`, `prelinked=` |

---

## How to pick up
1. Quit Mazari AutoCut.exe.
2. Reopen Premiere **Window → Extensions → Mazari AutoCut**.
3. Log should show `Stage 4 prelink · … · safetyRelinked=N` and Stage 5 `prelinked=` / `safety=` (safety near 0 when prelink held).
