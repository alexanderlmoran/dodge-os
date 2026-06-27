import Database from 'better-sqlite3'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { SCHEMA } from './schema'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const DB_PATH = path.resolve(__dirname, '../../data/dodge-os.db')

let _db: Database.Database | null = null

export function db(): Database.Database {
  if (_db) return _db
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
  const d = new Database(DB_PATH)
  d.pragma('journal_mode = WAL')
  d.pragma('foreign_keys = ON')
  d.exec(SCHEMA)
  migrate(d)
  _db = d
  return d
}

// Additive column migrations (CREATE IF NOT EXISTS can't add columns to an existing table).
function migrate(d: Database.Database) {
  const cols = (table: string) => new Set((d.pragma(`table_info(${table})`) as { name: string }[]).map((c) => c.name))
  const v = cols('vehicles')
  const add: [string, string][] = [
    ['market_value', 'REAL'], ['loan_balance', 'REAL'], ['monthly_payment', 'REAL'],
  ]
  for (const [name, type] of add) {
    if (!v.has(name)) d.exec(`ALTER TABLE vehicles ADD COLUMN ${name} ${type}`)
  }
  // photos.analysis added after the photos table shipped — backfill on existing DBs
  const photoCols = cols('photos')
  if (photoCols.size && !photoCols.has('analysis')) d.exec('ALTER TABLE photos ADD COLUMN analysis TEXT')
}
