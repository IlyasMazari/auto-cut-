# Build / Fix Verification — Compact Audio Track Rows

**Date:** 2026-11-22  

## Protected (untouched)
| Backup | Status |
|---|---|
| `_backup_v2_stable` | Untouched (hash ≠ live) |
| `_backup_pre_prelink_2026-11-22` | Untouched (hash ≠ live) |
| `مزاري اوتوكات_backup_v1_stable` | Untouched (hash ≠ live) |
| `_backup_vl_stable` | Not present as a separate folder |

---

## UI change

Audio track rows are compact single-line cards showing:
- Checkbox + **A1 / A2 / …** only (no group/link/stream/path/name/clips badges)
- Core controls: Mode + Manual dB
- Tiny silence-count digit (no “Silences:” label)
- Stream `<select>` kept hidden for engine/persistence

Tighter padding, gap, and control sizing in `renderer/style.css` (+ matching AppData CEP `client/style.css`).

Intact: Revert/Done, post-Validate restore, ranges scoping, frozen groups, Stage 4/5 link behavior, live margins, persistent settings, collapsible Log.

Host `index.jsx` unchanged.

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData host | **Match** `0C5E69B503C06F…1CAAD634` |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `npm run build` | **exit 0** |
| Packaged asar | `track-card-row`, `.track-id`, `.track-stream-hidden`; no group badge markup |

---

## How to pick up
1. Quit Mazari AutoCut.exe → reopen CEP panel / app.
2. Refresh Sequence — tracks show as compact **A#** rows only.
