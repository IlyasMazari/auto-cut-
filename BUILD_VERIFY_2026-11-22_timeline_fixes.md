# Build / Fix Verification — Timeline Restore, Ranges, Groups, Stage 5

**Date:** 2026-11-22  
**Targets modified:**
- `Mazari-AutoCut-Standalone\host\index.jsx`
- `Mazari-AutoCut-Standalone\renderer\app.js`
- `%AppData%\Adobe\CEP\extensions\com.mazari.autocut\host\index.jsx` (byte-identical sync)

**Protected (read-only, not modified):**
- `Mazari-AutoCut-Standalone\_backup_v2_stable` (0 files touched this session)
- `Desktop\مزاري اوتوكات_backup_v1_stable` (0 files touched this session)
- `_backup_vl_stable` was not present as a separate folder on Desktop; v1/v2 stables left untouched

---

## Fixes shipped

### 1. Full timeline state restoration
- `mazSnapHeaders` / `mazRestoreHeaders` now capture & restore **mute**, **solo** (QE), **lock**, **sync lock**, **target**, and **linked selection**.
- Validate path (`mazPrepareTrackForRender` / `mazRestoreTrackMuteStates`) also snaps/restores solo + video mute.
- Stage 4 (`runAutoRazor`), Stage 5 (`executeAlternatingSectionPlan`), and legacy `runAutoCut` always restore in `finally` (success, failure, early exit).

### 2. Stale `perTrackRanges` cleared / scoped
- Validate always starts with `perTrackRanges = {}`.
- Unchecking a track deletes that key and prunes the map.
- Cut scopes payload to **enabled tracks only** (`scopePerTrackRanges`).
- Host `mazResolveCutTrackKeys` ignores stale perTrack keys when `enabledTracks` is non-empty.

### 3. Character / track group isolation
- `mazCharGroup(..., { restrictAudio: enabled })` will not pull unrequested audio siblings (e.g. A5 when only A6 selected).
- Stage 4 emits `frozenGroups`; Stage 5 reuses them via `mazPickCharGroup` so post-razor link expansion cannot widen the group.

### 4. Stage 5 performance + naming clarity
- Clip index (`mazBuildLiftClipIndex` / `mazLiftWindowFromIndex`) reused across delete windows; live-scan fallback only on miss.
- Progress emits every 25 ops (was 10).
- Snapshot message clarifies: working sequence keeps original name; backup is `__AutoCut_Backup_*` in `_AutoCut_Backups`.
- Revert (`revertAutoCut` / `__AutoCut_Trash_*`) and Done paths unchanged.

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData `host\index.jsx` SHA-256 | **Match** `0481DE7771F4…C2D936` |
| `node scripts/es3-check-host.js` (Standalone) | **ES3_OK** |
| `node scripts/es3-check-host.js` (AppData) | **ES3_OK** |
| `node --check renderer/app.js` | **OK** |
| `npm run build` | **exit 0** |
| Packaged `dist\win-unpacked\resources\app.asar` | mtime **2026-11-22 04:28:59**, contains `scopePerTrackRanges`, `frozenGroups`, `validateTrack`, Stage 4/5 symbols |
| Packaged exe | `dist\win-unpacked\Mazari AutoCut.exe` mtime **2026-11-22 04:29:00** |
| Backup folders modified | **None** |

---

## How to pick up

1. Quit any running **Mazari AutoCut.exe**.
2. In Premiere: close and reopen **Window → Extensions → Mazari AutoCut** (reloads AppData host).
3. Confirm Stage 3 log: `working="…" · backup="__AutoCut_Backup_…" · bin=_AutoCut_Backups`.
4. Confirm Stage 4/5 groups stay scoped (e.g. A6 → `V?+A6`, not `…+A5+A6` unless A5 is also enabled).
5. Confirm mute/solo/lock/target return after Validate and after Cut.
