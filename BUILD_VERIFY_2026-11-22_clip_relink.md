# Build / Fix Verification — Clip Link Capture & Restore

**Date:** 2026-11-22  
**Targets modified:**
- `Mazari-AutoCut-Standalone\host\index.jsx`
- `Mazari-AutoCut-Standalone\renderer\app.js`
- `%AppData%\Adobe\CEP\extensions\com.mazari.autocut\host\index.jsx` (byte-identical sync)

**Protected (untouched):**
- `_backup_v2_stable` — 0 files touched
- `مزاري اوتوكات_backup_v1_stable` — 0 files touched
- `_backup_vl_stable` not present as a separate Desktop folder

---

## Fix summary

### Capture (before Stage 4 razor / before cut)
- New `mazCaptureClipLinkMap(seq, audioTracks, videoTracks)` records pre-cut A/V link groups: ticks, media path, projectItem node, track sets, `wasLinked`.
- Stage 4 captures the map **before** isolate/razor and returns `clipLinkMaps` to the client.

### Restore (after Stage 4 / Stage 5 / error `finally`)
- `mazRelinkMatchingSegments` re-links remaining unlinked V/A pairs that share identical start/end ticks on the captured group tracks via `seq.linkSelection()`.
- `mazPostEditRestoreState` order: linkedSelection OFF → relink → clear selection → restore mute/solo/lock/sync/target/linkedSelection.
- Cut pipeline: Stage 4 uses `deferClipRelink: true` so expensive mid-pipeline relink is skipped on success; Stage 5 always relinks Keep segments from the Stage-4 map (and on Stage 4 failure, relink still runs).
- Legacy `runAutoCut` also captures + relinks in `finally`.
- Revert / Done paths unchanged.

---

## Verification

| Check | Result |
|---|---|
| Standalone ↔ AppData host SHA-256 | **Match** `FB191DE8029E…4330CF` |
| `scripts/es3-check-host.js` | **ES3_OK** (both) |
| `node --check renderer/app.js` | **OK** |
| `npm run build` | **exit 0** |
| Packaged asar contains `deferClipRelink` / `clipLinkMaps` | **True** |
| Backups modified | **None** |

---

## How to pick up

1. Quit **Mazari AutoCut.exe**.
2. Reopen Premiere panel **Window → Extensions → Mazari AutoCut**.
3. After Cut, log should show Stage 4 clip-link map + `relink deferred→Stage5`, then Stage 5 `relinkedSegments=N`.
4. Confirm Keep segments that were linked pre-cut are linked again (V+A move together).
