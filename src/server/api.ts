import express from 'express'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { ensureSeed, seedDefaultItems } from './seed'
import { analyzePhoto } from './analyze'
import { db } from './db'
import * as repo from './repo'
import { currentMileage } from '../mileage'
import { recompute, getDashboard } from '../alerts'
import { decodeVin, fetchRecalls } from './research'
import { ingestLog } from './ingest'
import { startImportWatcher, watchDir } from './watch-imports'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Load local config (.env, gitignored) before anything reads process.env — e.g. IMPORT_WATCH_DIR
// pointing the auto-importer at an iCloud folder. Absolute path so it's cwd-independent; no-op
// if there's no .env.
try { process.loadEnvFile(path.resolve(__dirname, '../../.env')) } catch { /* no .env — use defaults */ }

const PORT = Number(process.env.PORT) || 4319
const PHOTOS_DIR = path.resolve(__dirname, '../../data/photos')
fs.mkdirSync(PHOTOS_DIR, { recursive: true })

const app = express()
app.use(express.json({ limit: '25mb' })) // OBD trip logs can be large

const DEFAULT_VEHICLE = ensureSeed()
recompute(DEFAULT_VEHICLE)

function dash(res: express.Response, vid: number) {
  recompute(vid)
  const d = getDashboard(vid)
  if (!d) return res.status(404).json({ error: 'vehicle not found' })
  res.json(d)
}

function estMiles(vid: number): number {
  const v = repo.getVehicle(vid)
  return v ? currentMileage(v, repo.getMileageReadings(vid)).miles : 0
}

function logService(vid: number, b: any) {
  repo.addServiceLog({
    vehicle_id: vid,
    item_key: b.item_key,
    performed_at: b.performed_at ?? undefined,
    mileage: b.mileage != null ? Number(b.mileage) : estMiles(vid),
    parts: b.parts ?? null,
    cost: b.cost != null ? Number(b.cost) : null,
    vendor: b.vendor ?? null,
    notes: b.notes ?? null,
  })
}

// --------------------------------- routes ---------------------------------
app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'dodge-os', vehicle: DEFAULT_VEHICLE, watchDir: watchDir() }))

app.get('/api/state', (req, res) => dash(res, Number(req.query.vehicle) || DEFAULT_VEHICLE))
app.get('/api/vehicles', (_req, res) => res.json(repo.listVehicles()))
app.post('/api/vehicles', (req, res) => {
  const name = String(req.body?.name || '').trim()
  if (!name) return res.status(400).json({ error: 'name required' })
  const id = repo.createVehicle({
    name, vin: req.body?.vin ?? null, year: req.body?.year != null ? Number(req.body.year) : null,
    make: req.body?.make ?? null, model: req.body?.model ?? null, trim: req.body?.trim ?? null,
    engine: req.body?.engine ?? null, drivetrain: req.body?.drivetrain ?? null,
  })
  seedDefaultItems(id) // editable interval template to start from
  recompute(id)
  res.json({ id, dashboard: getDashboard(id) })
})

app.patch('/api/vehicle/:id', (req, res) => {
  const id = Number(req.params.id)
  repo.updateVehicle(id, req.body || {})
  dash(res, id)
})

app.post('/api/mileage', (req, res) => {
  const vid = Number(req.body?.vehicle) || DEFAULT_VEHICLE
  const miles = Number(req.body?.miles)
  if (!Number.isFinite(miles)) return res.status(400).json({ error: 'miles (number) required' })
  repo.addMileageReading(vid, miles, 'user', req.body?.note ?? null, req.body?.reading_at ?? undefined)
  dash(res, vid)
})

app.post('/api/service', (req, res) => {
  const vid = Number(req.body?.vehicle) || DEFAULT_VEHICLE
  if (!req.body?.item_key) return res.status(400).json({ error: 'item_key required' })
  logService(vid, req.body)
  dash(res, vid)
})

app.post('/api/alerts/:id/snooze', (req, res) => {
  const a = repo.getAlert(Number(req.params.id))
  if (!a) return res.status(404).json({ error: 'alert not found' })
  const days = Number(req.body?.days) || 14
  repo.updateAlert(a.id, { state: 'snoozed', snooze_until: new Date(Date.now() + days * 86_400_000).toISOString() })
  dash(res, a.vehicle_id)
})

app.post('/api/alerts/:id/resolve', (req, res) => {
  const a = repo.getAlert(Number(req.params.id))
  if (!a) return res.status(404).json({ error: 'alert not found' })
  if (a.source === 'schedule') {
    // Resolving maintenance = logging the service (resets the interval); recompute auto-clears it.
    logService(a.vehicle_id, { item_key: a.ref_key, ...req.body })
  } else if (a.source === 'recall' || a.source === 'repair' || a.source === 'note') {
    repo.resolveFlagByRef(a.vehicle_id, a.source, a.ref_key)
  } else {
    repo.updateAlert(a.id, { state: 'resolved' })
  }
  dash(res, a.vehicle_id)
})

// Research a VIN against free NHTSA databases: decode specs + import open recalls.
app.post('/api/research/vin', async (req, res) => {
  const vid = Number(req.body?.vehicle) || DEFAULT_VEHICLE
  const vin = String(req.body?.vin || '').trim().toUpperCase()
  if (vin.length !== 17) return res.status(400).json({ error: 'a 17-character VIN is required' })
  try {
    const decoded = await decodeVin(vid, vin)
    const v = repo.getVehicle(vid)
    let recalls = 0
    if (v?.make && v?.model && v?.year) recalls = await fetchRecalls(vid, v.make, v.model, v.year)
    recompute(vid)
    res.json({ decoded: !!decoded, recalls, dashboard: getDashboard(vid) })
  } catch (e: any) {
    res.status(502).json({ error: 'NHTSA lookup failed', detail: String(e?.message || e) })
  }
})

app.patch('/api/items/:id', (req, res) => {
  repo.updateItem(Number(req.params.id), req.body || {})
  dash(res, repo.getItemById(Number(req.params.id))?.vehicle_id ?? DEFAULT_VEHICLE) // route to the item's vehicle
})

// ---- spending ----
app.post('/api/expenses', (req, res) => {
  const vid = Number(req.body?.vehicle) || DEFAULT_VEHICLE
  const amount = Number(req.body?.amount)
  if (!Number.isFinite(amount)) return res.status(400).json({ error: 'amount (number) required' })
  if (!req.body?.description) return res.status(400).json({ error: 'description required' })
  repo.addExpense({ vehicle_id: vid, ...req.body, amount, category: req.body.category || 'parts' })
  dash(res, vid)
})
app.patch('/api/expenses/:id', (req, res) => {
  const e = repo.getExpense(Number(req.params.id))
  if (!e) return res.status(404).json({ error: 'expense not found' })
  repo.updateExpense(e.id, req.body || {})
  dash(res, e.vehicle_id)
})
app.delete('/api/expenses/:id', (req, res) => {
  const e = repo.getExpense(Number(req.params.id))
  if (!e) return res.status(404).json({ error: 'expense not found' })
  repo.deleteExpense(e.id)
  dash(res, e.vehicle_id)
})

// ---- backup / export: the SQLite log IS the product ----
const todayStamp = () => new Date().toISOString().slice(0, 10)
app.get('/api/export.db', (_req, res) => {
  const tmp = path.join(os.tmpdir(), `dodgeos-${crypto.randomUUID()}.db`)
  try {
    db().exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`) // consistent snapshot, even under WAL
    res.download(tmp, `dodge-os-${todayStamp()}.db`, () => { try { fs.unlinkSync(tmp) } catch { /* gone */ } })
  } catch (e: any) { res.status(500).json({ error: 'backup failed', detail: String(e?.message || e) }) }
})
app.get('/api/export.json', (_req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="dodge-os-${todayStamp()}.json"`)
  res.json(repo.exportData())
})

// ---- photos: dipstick shots / receipts attached to a service or oil entry ----
app.use('/photos', express.static(PHOTOS_DIR))
app.post('/api/photo', (req, res) => {
  const vid = Number(req.body?.vehicle) || DEFAULT_VEHICLE
  const m = String(req.body?.dataUrl || '').match(/^data:image\/(png|jpe?g|webp|heic|heif|gif);base64,(.+)$/i)
  if (!m) return res.status(400).json({ error: 'dataUrl (base64 image) required' })
  const srcExt = m[1].toLowerCase().replace('jpeg', 'jpg')
  const buf = Buffer.from(m[2], 'base64')
  let filename: string
  try {
    if (srcExt === 'heic' || srcExt === 'heif') {
      // browsers can't display HEIC and Claude vision rejects it — transcode to JPEG via macOS sips
      const tmp = path.join(os.tmpdir(), `${crypto.randomUUID()}.${srcExt}`)
      fs.writeFileSync(tmp, buf)
      filename = `${crypto.randomUUID()}.jpg`
      execFileSync('sips', ['-s', 'format', 'jpeg', tmp, '--out', path.join(PHOTOS_DIR, filename)])
      try { fs.unlinkSync(tmp) } catch { /* temp gone */ }
    } else {
      filename = `${crypto.randomUUID()}.${srcExt}`
      fs.writeFileSync(path.join(PHOTOS_DIR, filename), buf)
    }
  } catch (e: any) { return res.status(500).json({ error: 'could not save image', detail: String(e?.message || e) }) }
  repo.addPhoto({ vehicle_id: vid, kind: String(req.body?.kind || 'general'), ref_id: req.body?.ref_id != null ? Number(req.body.ref_id) : null, filename, caption: req.body?.caption ?? null })
  dash(res, vid)
})
app.delete('/api/photo/:id', (req, res) => {
  const p = repo.getPhoto(Number(req.params.id))
  if (!p) return res.status(404).json({ error: 'photo not found' })
  try { fs.unlinkSync(path.join(PHOTOS_DIR, p.filename)) } catch { /* file already gone */ }
  repo.deletePhoto(p.id)
  dash(res, p.vehicle_id)
})
// Read the image with Claude vision and log the interpretation onto the photo.
app.post('/api/photo/:id/analyze', async (req, res) => {
  const p = repo.getPhoto(Number(req.params.id))
  if (!p) return res.status(404).json({ error: 'photo not found' })
  const r = await analyzePhoto(PHOTOS_DIR, p.filename)
  if (!r.ok) return res.status(r.error.includes('ANTHROPIC_API_KEY') ? 503 : 502).json({ error: r.error })
  repo.setPhotoAnalysis(p.id, r.text)
  dash(res, p.vehicle_id)
})

// ---- fuel: log gas fill-ups ----
app.post('/api/fuel', (req, res) => {
  const vid = Number(req.body?.vehicle) || DEFAULT_VEHICLE
  const cost = Number(req.body?.cost)
  if (!Number.isFinite(cost) || cost <= 0) return res.status(400).json({ error: 'cost (positive number) required' })
  repo.addFuelEvent({
    vehicle_id: vid, cost,
    gallons: req.body?.gallons != null && req.body.gallons !== '' ? Number(req.body.gallons) : null,
    mileage: req.body?.mileage != null && req.body.mileage !== '' ? Number(req.body.mileage) : estMiles(vid),
    occurred_at: req.body?.occurred_at ?? undefined, note: req.body?.note ?? null,
  })
  dash(res, vid)
})
app.delete('/api/fuel/:id', (req, res) => {
  const e = repo.getFuelEvent(Number(req.params.id))
  if (!e) return res.status(404).json({ error: 'fuel event not found' })
  repo.deleteFuelEvent(e.id)
  dash(res, e.vehicle_id)
})

// ---- oil consumption: log top-offs between changes ----
app.post('/api/oil', (req, res) => {
  const vid = Number(req.body?.vehicle) || DEFAULT_VEHICLE
  const quarts = Number(req.body?.quarts)
  if (!Number.isFinite(quarts) || quarts <= 0) return res.status(400).json({ error: 'quarts (positive number) required' })
  repo.addOilEvent({
    vehicle_id: vid, quarts,
    mileage: req.body?.mileage != null && req.body.mileage !== '' ? Number(req.body.mileage) : estMiles(vid),
    occurred_at: req.body?.occurred_at ?? undefined, note: req.body?.note ?? null,
  })
  dash(res, vid)
})
app.delete('/api/oil/:id', (req, res) => {
  const e = repo.getOilEvent(Number(req.params.id))
  if (!e) return res.status(404).json({ error: 'oil event not found' })
  repo.deleteOilEvent(e.id)
  dash(res, e.vehicle_id)
})

// ---- editable service log ---- (route the response to the entry's own vehicle)
app.patch('/api/service/:id', (req, res) => {
  const vid = repo.getServiceEntry(Number(req.params.id))?.vehicle_id ?? DEFAULT_VEHICLE
  repo.updateServiceLog(Number(req.params.id), req.body || {})
  dash(res, vid)
})
app.delete('/api/service/:id', (req, res) => {
  const vid = repo.getServiceEntry(Number(req.params.id))?.vehicle_id ?? DEFAULT_VEHICLE
  repo.deleteServiceLog(Number(req.params.id))
  dash(res, vid)
})

// Import an OBD trip log exported from an iOS app → real scan (DTCs, fuel trims, VIN).
// This is the permanent ingest path: macOS 27 can't hold the MX+ Bluetooth-serial link.
app.post('/api/import', (req, res) => {
  const vid = Number(req.body?.vehicle) || DEFAULT_VEHICLE
  const text = String(req.body?.text || '')
  const filename = String(req.body?.filename || 'upload')
  if (!text.trim()) return res.status(400).json({ error: 'empty file' })

  let r
  try { r = ingestLog(vid, filename, text) } catch (e: any) { return res.status(400).json({ error: 'could not parse log', detail: String(e?.message || e) }) }
  if (!r.ok) return res.status(422).json({ error: 'nothing recognized in this log — send me a sample to tune the parser', parsed: r.parsed })
  res.json({ ok: true, duplicate: !!r.duplicate, parsed: r.parsed, dashboard: getDashboard(vid) })
})

// Live Mac scan is disabled — macOS 27 can't sustain the MX+ Bluetooth-serial link.
app.post('/api/scan', (_req, res) =>
  res.status(501).json({
    error: 'Live Mac-Bluetooth scan is disabled',
    detail: 'macOS 27 drops the MX+ serial link. Record a trip in an iOS OBD app, export the log, and use Import.',
  }),
)

// Serve the built SPA in production (`npm run build` → dist). In dev, Vite serves on :5190.
const dist = path.resolve(__dirname, '../../dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}

app.listen(PORT, () => {
  console.log(`[dodge-os] api → http://localhost:${PORT}  (vehicle #${DEFAULT_VEHICLE})`)
  startImportWatcher(DEFAULT_VEHICLE)
})
