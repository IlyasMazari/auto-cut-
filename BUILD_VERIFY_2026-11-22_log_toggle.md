# Build / Fix Verification — Collapsible Log Toggle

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

Log panel is **collapsed by default** on boot (no screen space).

A **Log** button sits **below** the log section and toggles visibility:
- `aria-expanded` / `aria-controls` / `aria-hidden` / `hidden`
- Live `log()` writes continue while collapsed; auto-scroll runs when opened
- Session-only expand state (always starts collapsed)

| Surface | Files |
|---|---|
| Standalone | `renderer/index.html`, `renderer/style.css`, `renderer/app.js` |
| AppData CEP bridge | `client/index.html`, `client/style.css`, `client/main.js` |

Host `index.jsx` unchanged. Intact: Revert/Done, post-Validate restore, ranges scoping, frozen groups, Stage 4/5 link behavior, live margins, persistent settings.

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData host | **Match** `0C5E69B503C06F…1CAAD634` |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `npm run build` | **exit 0** |
| Packaged asar | `btnToggleLog`, `is-collapsed`, `.log-toggle`, `setLogOpen` |

---

## How to pick up
1. Quit Mazari AutoCut.exe → reopen CEP panel / app.
2. Boot shows tracks/settings only; **Log** button at bottom.
3. Click **Log** to expand; click again to collapse.
