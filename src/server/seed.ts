import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { db } from './db'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SEED_FILE = path.resolve(__dirname, '../../seed/intervals.charger-sxt-2021.json')

interface SeedItem {
  key: string; label: string; category: string
  interval_miles: number | null; interval_months: number | null
  severity_weight: number; note: string
}
interface SeedFile {
  vehicle: {
    name: string; year: number; make: string; model: string; trim: string
    engine: string; drivetrain: string; obd_adapter: string
  }
  source_note: string
  items: SeedItem[]
}

/** Idempotent: creates the seeded vehicle + items if the DB is empty. Returns vehicle id. */
export function ensureSeed(): number {
  const d = db()
  const existing = d.prepare('SELECT id FROM vehicles ORDER BY id LIMIT 1').get() as { id: number } | undefined
  if (existing) {
    backfillItems(existing.id)
    return existing.id
  }

  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')) as SeedFile
  const v = seed.vehicle
  const info = d.prepare(`
    INSERT INTO vehicles (name, year, make, model, trim, engine, drivetrain, obd_adapter)
    VALUES (@name, @year, @make, @model, @trim, @engine, @drivetrain, @obd_adapter)
  `).run(v)
  const vehicleId = Number(info.lastInsertRowid)
  insertItems(vehicleId, seed.items)
  console.log(`[seed] created vehicle #${vehicleId} "${v.name}" with ${seed.items.length} maintenance items`)
  return vehicleId
}

function insertItems(vehicleId: number, items: SeedItem[]) {
  const stmt = db().prepare(`
    INSERT OR IGNORE INTO maintenance_items
      (vehicle_id, key, label, category, interval_miles, interval_months, severity_weight, source_note, custom)
    VALUES (@vehicle_id, @key, @label, @category, @interval_miles, @interval_months, @severity_weight, @source_note, 0)
  `)
  const tx = db().transaction((rows: SeedItem[]) => {
    for (const it of rows) {
      stmt.run({
        vehicle_id: vehicleId, key: it.key, label: it.label, category: it.category,
        interval_miles: it.interval_miles, interval_months: it.interval_months,
        severity_weight: it.severity_weight, source_note: it.note,
      })
    }
  })
  tx(items)
}

/** Add any new seed items to an existing vehicle without clobbering user edits. */
function backfillItems(vehicleId: number) {
  if (!fs.existsSync(SEED_FILE)) return
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')) as SeedFile
  insertItems(vehicleId, seed.items) // INSERT OR IGNORE keeps existing (custom) rows
}

/** Give a newly-added vehicle the default maintenance-interval template (editable). */
export function seedDefaultItems(vehicleId: number) {
  backfillItems(vehicleId)
}

// Run directly: `npm run db:seed`
if (import.meta.url === `file://${process.argv[1]}`) {
  const id = ensureSeed()
  console.log(`[seed] ready. default vehicle id = ${id}`)
}
