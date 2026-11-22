# Stable v2 Snapshot Summary — 2026-11-22

## Created
**Protected directory:** `C:\Users\yasmz\OneDrive\Desktop\Mazari-AutoCut-Standalone\_backup_v2_stable\`

Marked read-only (`attrib +R` / `IsReadOnly`) with:
- `PROTECTED_MANIFEST.md`
- `DO_NOT_EDIT.txt`

## Left untouched
- `مزاري اوتوكات_backup_v1_stable` (workspace / `_backup_v1_stable`)
- `Mazari_AutoCut_CEP_STABLE_BACKUP`
- Live runtime trees remain intact:
  - `Mazari-AutoCut-Standalone\` (working copy)
  - `%AppData%\Adobe\CEP\extensions\com.mazari.autocut\`

## Verification at snapshot time
| Check | Result |
|---|---|
| Standalone ↔ AppData `host\index.jsx` parity | **Match** |
| Snapshot hosts match live hosts | **Match** |
| `scripts\es3-check-host.js` | **ES3_OK** |

## Snapshot payload
- `Mazari-AutoCut-Standalone/` — host, renderer, lib, scripts, main/preload/package, docs  
- `Mazari-AutoCut-Standalone/dist-win-unpacked-META/` — packaged `app.asar` + exe META  
- `AppData_CEP_com.mazari.autocut/` — CEP bridge + host mirror  

Treat `_backup_v2_stable` as a frozen reference; restore only by intentional copy-out.
