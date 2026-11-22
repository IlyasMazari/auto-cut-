# Packaged Build Verification — 2026-11-22

## Command
```bat
cd /d C:\Users\yasmz\OneDrive\Desktop\Mazari-AutoCut-Standalone
npm run build
```
(`electron-builder --win --dir` → `dist\win-unpacked\`)

## Result
| Check | Status |
|---|---|
| Build exit code | **0 (success)** |
| Output exe | `dist\win-unpacked\Mazari AutoCut.exe` (mtime 2026-11-22 03:42) |
| Output asar | `dist\win-unpacked\resources\app.asar` (115 417 bytes, mtime 2026-11-22 03:42) |
| `validateTrack` in asar | **True** |
| `Validate start` in asar | **True** |
| `mazPrepareTrackForRender` in asar | **True** |
| `runAutoRazor` in asar | **True** |
| `executeAlternatingSectionPlan` in asar | **True** |
| `temp:allocValidatePaths` in asar | **True** |
| Legacy `Analyze start` in asar | **False** (replaced by Validate) |
| Standalone ↔ AppData `host\index.jsx` hash match | **True** |
| `scripts\es3-check-host.js` | **ES3_OK** |
| `_backup_v1_stable` host untouched | **True** (different hash from live) |

## How to pick up the new build
1. Quit any running **Mazari AutoCut.exe**.
2. In Premiere: close and reopen **Window → Extensions → Mazari AutoCut** (CEP prefers `dist\win-unpacked\Mazari AutoCut.exe`).
3. Confirm log shows: `Validate start (mute → render → unmute → mono → auto-threshold).`
4. Confirm you do **not** see legacy `Queued A6 -> 0:a:N · <source media path>` as the analysis path.
