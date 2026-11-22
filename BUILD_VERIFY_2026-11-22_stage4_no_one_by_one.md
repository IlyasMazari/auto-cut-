# Build / Fix Verification — Stage 4 No One-by-One Relink

**Date:** 2026-11-22  

## Protected (untouched)
| Backup | Status |
|---|---|
| `_backup_v2_stable` | Untouched (hash differs from live) |
| `_backup_pre_prelink_2026-11-22` | Untouched (hash differs from live) |
| `مزاري اوتوكات_backup_v1_stable` | Untouched (hash differs from live) |
| `_backup_vl_stable` | Not present as a separate folder |

---

## Stage 4 fix (`runAutoRazor`)

**Cause:** Post-razor safety called `mazRelinkMatchingSegments` for every `wasLinked` group, selecting speech + partner clips per time-bucket (`safetyRelinked` could hit hundreds) even when links were already present and `linkedSelection` was ON during razor.

**Behavior now:**
1. **Phase A** — capture link maps (no razor)
2. **Phase B** — if `wasLinked` + `entryCount > 0`, **skip** prelink selection entirely; otherwise batch-link only real unlinked pairs
3. **Phase C** — razor with `linkedSelection` ON for preserve groups; mark `skipSafetyRelink`
4. **Finally** — when any preserve/linkedSelection group ran, **defer safety relink** → `safetyRelinked=0` + `(skipped: linkedSelection)`; restore mute/solo/lock/sync/target/linkedSelection only

`mazRelinkMatchingSegments` still early-outs when no unlinked pairs; when needed it collects buckets first and avoids full-group clear between pairs.

Stage 5 fast safety early-out, Revert/Done, post-Validate restore, `perTrackRanges` scoping, frozen groups unchanged.

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData host | **Match** `B9648B8325A139…425A6ABF` |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `npm run build` | **exit 0** (`BUILD_OK`) |
| Markers in host | `skipSafetyRelink`, `safetyRelinkSkipped`, `skippedPrelinkAlreadyLinked`, `linkedSelectionDuringRazor` |

---

## How to pick up
1. Quit Mazari AutoCut.exe.
2. Reopen Premiere **Window → Extensions → Mazari AutoCut**.
3. Stage 4 log should show `safetyRelinked=0 (skipped: linkedSelection)` when groups were already linked — no speech/partner one-by-one selection after razor.
