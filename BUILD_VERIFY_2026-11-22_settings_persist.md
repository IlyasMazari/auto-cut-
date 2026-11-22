# Build / Fix Verification — Settings Persist Across Full PC Reboot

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

UI settings (margins B/A, min silence/talk, track enable/mode/manual/stream) lived **only in HTML defaults + memory**. Nothing was written to disk, so a full PC shutdown/reboot reset everything.

## Fix

| Layer | Behavior |
|---|---|
| **main.js** | `settings:load` / `settings:save` → atomic JSON write |
| **preload.js** | `loadUiSettings` / `saveUiSettings` on `premiereBridge` |
| **renderer/app.js** | Load on boot; save on change (+ debounce); flush on `beforeunload` |

### Disk paths (survive reboot)
1. **Primary:** `%AppData%\mazari-autocut-standalone\ui-settings.json` (Electron `userData`)
2. **Mirror:** `%AppData%\Adobe\CEP\extensions\com.mazari.autocut\ui-settings.json`

### Persisted fields
- Globals: `minSilenceMs`, `minTalkMs`, `marginBeforeMs`, `marginAfterMs`
- Per-sequence tracks (`sequenceID`): enabled, mode, manualDb, streamIndex

Intact: Revert/Done, post-Validate restore, `perTrackRanges` scoping, frozen groups, Stage 4 no-one-by-one, Stage 5 fast safety, live margins B/A re-bake.

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData host | **Match** `0C5E69B503C06F…1CAAD634` (unchanged) |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `npm run build` | **exit 0** |
| Packaged asar | `settings:load/save`, `loadUiSettings`, `loadUiSettingsFromDisk` present |

---

## How to verify after reboot
1. Quit Mazari AutoCut.exe → reopen CEP panel / app.
2. Boot log: `Settings loaded · source=userData|cepMirror · B=… A=…`.
3. Change margins/tracks → first save logs `Settings persist ON · … (+CEP mirror)`.
4. Full PC restart → same values reload (no HTML defaults overwrite).
