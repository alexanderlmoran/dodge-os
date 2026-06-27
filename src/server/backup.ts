// Local timestamped backup of the whole DB (the log IS the product). `npm run backup`.
// Writes a consistent snapshot to data/backups/ (gitignored) — even while the app is running.
import fs from 'node:fs'
import path from 'node:path'
import { db, DB_PATH } from './db'

const dir = path.resolve(path.dirname(DB_PATH), 'backups')
fs.mkdirSync(dir, { recursive: true })
const out = path.join(dir, `dodge-os-${new Date().toISOString().replace(/[:.]/g, '-')}.db`)
db().exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`)
console.log(`[backup] wrote ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`)
