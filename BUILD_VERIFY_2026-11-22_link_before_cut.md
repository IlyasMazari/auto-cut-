# Build / Fix Verification — Link Before Razor/Delete

**Date:** 2026-11-22  

## Protected (untouched)
| Backup | Status |
|---|---|
| `_backup_v2_stable` | Untouched |
| `_backup_pre_prelink_2026-11-22` | Untouched |
| `مزاري اوتوكات_backup_v1_stable` | Untouched |
| `_backup_vl_stable` | Not present as a separate folder |

---

## Execution order (strict)

### Stage 4 `runAutoRazor`
1. **Phase A** — resolve groups + capture `clipLinkMaps` (no razor)
2. **Phase B** — `Linking clips before razor…` batch `mazEnsureGroupPrelinked` for all preserve groups
3. **Phase C** — razor only (linkedSelection ON while linked groups cut)
4. **Finally** — one fast safety relink (early-out if already linked) + mute/solo/lock/sync/target/linkedSelection restore

### Stage 5 `executeAlternatingSectionPlan`
1. **Phase A** — resolve groups + maps (no delete)
2. **Phase B** — `Linking clips before delete…` batch prelink
3. **Phase C** — alternating delete only
4. **Finally** — fast safety + header restore (no mid-loop per-section relink)

Post-Validate full timeline restore, Revert/Done, `perTrackRanges` scoping, frozen groups unchanged.

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData host | **Match** `79D994D935B1…1F6FF7` |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `npm run build` | **exit 0** |
| Packaged asar | contains `link-before-razor` / `link-before-delete` |

---

## How to pick up
1. Quit Mazari AutoCut.exe.
2. Reopen Premiere **Window → Extensions → Mazari AutoCut**.
3. Cut log should show `Stage 4 link-before-razor` then razors; Stage 5 `link-before-delete` then lifts; `safetyRelinked` near 0 when prelink held.
