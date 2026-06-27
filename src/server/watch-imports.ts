import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { ingestLog } from './ingest'
import { recompute } from '../alerts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Point IMPORT_WATCH_DIR at an iCloud/Files folder to auto-ingest exports from the phone.
// Resolved lazily (not at module load) so a .env loaded during boot is honored.
export function watchDir(): string {
  return process.env.IMPORT_WATCH_DIR || path.resolve(__dirname, '../../imports')
}

/** Auto-import any OBD log dropped into the watch folder (and anything already there on boot). */
export function startImportWatcher(vehicleId: number): void {
  const WATCH_DIR = watchDir()
  const processedDir = path.join(WATCH_DIR, 'processed')
  fs.mkdirSync(processedDir, { recursive: true })
  console.log(`[watch] drop OBD logs in ${WATCH_DIR} → auto-imported`)

  const tryImport = (file: string) => {
    if (!file || !/\.(csv|json|txt)$/i.test(file) || file.startsWith('.')) return
    const full = path.join(WATCH_DIR, file)
    let text: string
    try { if (!fs.statSync(full).isFile()) return; text = fs.readFileSync(full, 'utf8') } catch { return }
    if (!text.trim()) return
    try {
      const r = ingestLog(vehicleId, file, text)
      if (r.ok) {
        console.log(r.duplicate
          ? `[watch] ${file} — already imported (skipped); archived`
          : `[watch] imported ${file} — ${r.parsed.samples.length} readings, ${r.parsed.dtcs.length} codes`)
        fs.renameSync(full, path.join(processedDir, `${stamp()}__${file}`)) // archive either way so it won't re-trigger
      } else {
        console.log(`[watch] ${file}: nothing recognized, left in place`)
      }
    } catch (e) { console.warn(`[watch] failed on ${file}:`, (e as Error).message) }
  }

  for (const f of safeReaddir(WATCH_DIR)) tryImport(f)

  const debounce = new Map<string, ReturnType<typeof setTimeout>>()
  try {
    fs.watch(WATCH_DIR, (_evt, file) => {
      if (!file) return
      clearTimeout(debounce.get(file))
      debounce.set(file, setTimeout(() => { tryImport(file); recompute(vehicleId) }, 600)) // let writes settle
    })
  } catch (e) { console.warn('[watch] could not watch folder:', (e as Error).message) }
}

function safeReaddir(dir: string): string[] {
  try { return fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()) } catch { return [] }
}
function stamp(): string {
  // ISO-ish, filesystem-safe; Date is fine in normal Node (not a workflow script)
  return new Date().toISOString().replace(/[:.]/g, '-')
}
