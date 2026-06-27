import { db } from './db'
import { band } from '../util'
import type {
  Vehicle, MaintenanceItem, ServiceLogEntry, MileageReading,
  Scan, DtcEvent, LiveSnapshot, Alert, Readiness, Flag, Expense, OilEvent, Photo, FuelEvent,
} from '../types'

export { band }

// ---- JSON helpers (parts/monitors/raw_meta/freeze_frame/breakdown are JSON text) ----
function parse(s: unknown): unknown {
  if (s == null) return null
  if (typeof s !== 'string') return s
  try { return JSON.parse(s) } catch { return s }
}
function serialize(v: unknown): unknown {
  if (v == null) return null
  if (typeof v === 'object') return JSON.stringify(v)
  return v
}

// Generic whitelisted update.
function update(table: string, id: number, fields: Record<string, unknown>, allowed: string[]) {
  const keys = Object.keys(fields).filter((k) => allowed.includes(k))
  if (!keys.length) return
  const set = keys.map((k) => `${k} = @${k}`).join(', ')
  const vals: Record<string, unknown> = { id }
  for (const k of keys) vals[k] = serialize(fields[k])
  db().prepare(`UPDATE ${table} SET ${set} WHERE id = @id`).run(vals)
}

// ---------------------------------- vehicles ----------------------------------
export function getDefaultVehicle(): Vehicle | undefined {
  return db().prepare('SELECT * FROM vehicles ORDER BY id LIMIT 1').get() as Vehicle | undefined
}
export function getVehicle(id: number): Vehicle | undefined {
  return db().prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Vehicle | undefined
}
export function listVehicles(): Vehicle[] {
  return db().prepare('SELECT * FROM vehicles ORDER BY id').all() as Vehicle[]
}
export function createVehicle(v: {
  name: string; vin?: string | null; year?: number | null; make?: string | null; model?: string | null
  trim?: string | null; engine?: string | null; drivetrain?: string | null; obd_adapter?: string | null
}): number {
  const info = db().prepare(`
    INSERT INTO vehicles (name, vin, year, make, model, trim, engine, drivetrain, obd_adapter)
    VALUES (@name, @vin, @year, @make, @model, @trim, @engine, @drivetrain, @obd_adapter)
  `).run({ vin: null, year: null, make: null, model: null, trim: null, engine: null, drivetrain: null, obd_adapter: null, ...v })
  return Number(info.lastInsertRowid)
}
export function updateVehicle(id: number, fields: Partial<Vehicle>) {
  update('vehicles', id, fields as Record<string, unknown>, [
    'name', 'vin', 'year', 'make', 'model', 'trim', 'engine', 'drivetrain',
    'obd_adapter', 'odometer', 'odometer_at', 'daily_miles_est', 'in_service_date',
    'market_value', 'loan_balance', 'monthly_payment',
  ])
}

// ------------------------------ maintenance_items ------------------------------
export function getItems(vehicleId: number): MaintenanceItem[] {
  return db()
    .prepare('SELECT * FROM maintenance_items WHERE vehicle_id = ? ORDER BY severity_weight DESC, label')
    .all(vehicleId) as MaintenanceItem[]
}
export function getItem(vehicleId: number, key: string): MaintenanceItem | undefined {
  return db()
    .prepare('SELECT * FROM maintenance_items WHERE vehicle_id = ? AND key = ?')
    .get(vehicleId, key) as MaintenanceItem | undefined
}
export function updateItem(id: number, fields: Partial<MaintenanceItem>) {
  update('maintenance_items', id, { ...fields, custom: 1 } as Record<string, unknown>, [
    'label', 'category', 'interval_miles', 'interval_months', 'severity_weight',
    'source_note', 'enabled', 'custom',
  ])
}

// -------------------------------- service_log ---------------------------------
export function getServiceLog(vehicleId: number, limit = 50): ServiceLogEntry[] {
  const rows = db()
    .prepare('SELECT * FROM service_log WHERE vehicle_id = ? ORDER BY performed_at DESC, id DESC LIMIT ?')
    .all(vehicleId, limit) as ServiceLogEntry[]
  return rows.map((r) => ({ ...r, parts: parse(r.parts) }))
}
export function getServiceEntry(id: number): ServiceLogEntry | undefined {
  const r = db().prepare('SELECT * FROM service_log WHERE id = ?').get(id) as ServiceLogEntry | undefined
  return r ? { ...r, parts: parse(r.parts) } : undefined
}
export function getItemById(id: number): MaintenanceItem | undefined {
  return db().prepare('SELECT * FROM maintenance_items WHERE id = ?').get(id) as MaintenanceItem | undefined
}
export function servicesForKey(vehicleId: number, key: string): ServiceLogEntry[] {
  const rows = db()
    .prepare('SELECT * FROM service_log WHERE vehicle_id = ? AND item_key = ? ORDER BY mileage ASC, performed_at ASC')
    .all(vehicleId, key) as ServiceLogEntry[]
  return rows.map((r) => ({ ...r, parts: parse(r.parts) }))
}
export function latestServiceForKey(vehicleId: number, key: string): ServiceLogEntry | undefined {
  const r = db()
    .prepare('SELECT * FROM service_log WHERE vehicle_id = ? AND item_key = ? ORDER BY performed_at DESC, id DESC LIMIT 1')
    .get(vehicleId, key) as ServiceLogEntry | undefined
  return r ? { ...r, parts: parse(r.parts) } : undefined
}
export function addServiceLog(e: {
  vehicle_id: number; item_key: string; performed_at?: string; mileage?: number | null
  parts?: unknown; cost?: number | null; vendor?: string | null; notes?: string | null
}): number {
  const info = db().prepare(`
    INSERT INTO service_log (vehicle_id, item_key, performed_at, mileage, parts, cost, vendor, notes)
    VALUES (@vehicle_id, @item_key, COALESCE(@performed_at, datetime('now')), @mileage, @parts, @cost, @vendor, @notes)
  `).run({
    vehicle_id: e.vehicle_id, item_key: e.item_key, performed_at: e.performed_at ?? null,
    mileage: e.mileage ?? null, parts: serialize(e.parts) ?? null, cost: e.cost ?? null,
    vendor: e.vendor ?? null, notes: e.notes ?? null,
  })
  return Number(info.lastInsertRowid)
}
export function updateServiceLog(id: number, fields: Partial<ServiceLogEntry>) {
  update('service_log', id, fields as Record<string, unknown>, [
    'item_key', 'performed_at', 'mileage', 'parts', 'cost', 'vendor', 'notes',
  ])
}
export function deleteServiceLog(id: number) {
  db().prepare('DELETE FROM service_log WHERE id = ?').run(id)
}

// ------------------------------------ expenses --------------------------------
export function listExpenses(vehicleId: number): Expense[] {
  return db()
    .prepare('SELECT * FROM expenses WHERE vehicle_id = ? ORDER BY (spent_at IS NULL), spent_at DESC, id DESC')
    .all(vehicleId) as Expense[]
}
export function getExpense(id: number): Expense | undefined {
  return db().prepare('SELECT * FROM expenses WHERE id = ?').get(id) as Expense | undefined
}
export function addExpense(e: {
  vehicle_id: number; amount: number; category: string; description: string
  spent_at?: string | null; vendor?: string | null; part_number?: string | null
  item_key?: string | null; installed?: number; date_approx?: number; source_ref?: string | null
}): number {
  const info = db().prepare(`
    INSERT INTO expenses (vehicle_id, spent_at, amount, category, description, vendor, part_number, item_key, installed, date_approx, source_ref)
    VALUES (@vehicle_id, @spent_at, @amount, @category, @description, @vendor, @part_number, @item_key, @installed, @date_approx, @source_ref)
  `).run({
    spent_at: null, vendor: null, part_number: null, item_key: null,
    installed: 1, date_approx: 0, source_ref: null, ...e,
  })
  return Number(info.lastInsertRowid)
}
export function updateExpense(id: number, fields: Partial<Expense>) {
  update('expenses', id, fields as Record<string, unknown>, [
    'spent_at', 'amount', 'category', 'description', 'vendor', 'part_number',
    'item_key', 'installed', 'date_approx', 'source_ref',
  ])
}
export function deleteExpense(id: number) {
  db().prepare('DELETE FROM expenses WHERE id = ?').run(id)
}

// ---------------------------------- export ------------------------------------
/** Portable JSON dump of the user-authored data (the .db file is the full backup). */
export function exportData() {
  const d = db()
  const all = (t: string) => d.prepare(`SELECT * FROM ${t}`).all()
  return {
    exported_at: new Date().toISOString(),
    vehicles: all('vehicles'), maintenance_items: all('maintenance_items'),
    service_log: all('service_log'), expenses: all('expenses'), oil_events: all('oil_events'),
    mileage_readings: all('mileage_readings'), scans: all('scans'), dtc_events: all('dtc_events'),
    flags: all('flags'), photos: all('photos'),
  }
}

// -------------------------------- fuel_events ---------------------------------
export function listFuelEvents(vehicleId: number): FuelEvent[] {
  return db().prepare('SELECT * FROM fuel_events WHERE vehicle_id = ? ORDER BY (mileage IS NULL), mileage DESC, occurred_at DESC, id DESC')
    .all(vehicleId) as FuelEvent[]
}
export function addFuelEvent(e: { vehicle_id: number; cost: number; gallons?: number | null; mileage?: number | null; occurred_at?: string | null; note?: string | null }): number {
  const info = db().prepare(`
    INSERT INTO fuel_events (vehicle_id, cost, gallons, mileage, occurred_at, note)
    VALUES (@vehicle_id, @cost, @gallons, @mileage, COALESCE(@occurred_at, datetime('now')), @note)
  `).run({ gallons: null, mileage: null, occurred_at: null, note: null, ...e })
  return Number(info.lastInsertRowid)
}
export function getFuelEvent(id: number): FuelEvent | undefined {
  return db().prepare('SELECT * FROM fuel_events WHERE id = ?').get(id) as FuelEvent | undefined
}
export function deleteFuelEvent(id: number) {
  db().prepare('DELETE FROM fuel_events WHERE id = ?').run(id)
}

// ---------------------------------- photos ------------------------------------
export function listPhotos(vehicleId: number): Photo[] {
  return db().prepare('SELECT * FROM photos WHERE vehicle_id = ? ORDER BY id DESC').all(vehicleId) as Photo[]
}
export function addPhoto(p: { vehicle_id: number; kind: string; ref_id?: number | null; filename: string; caption?: string | null }): number {
  const info = db().prepare(`
    INSERT INTO photos (vehicle_id, kind, ref_id, filename, caption)
    VALUES (@vehicle_id, @kind, @ref_id, @filename, @caption)
  `).run({ ref_id: null, caption: null, ...p })
  return Number(info.lastInsertRowid)
}
export function getPhoto(id: number): Photo | undefined {
  return db().prepare('SELECT * FROM photos WHERE id = ?').get(id) as Photo | undefined
}
export function setPhotoAnalysis(id: number, analysis: string) {
  db().prepare('UPDATE photos SET analysis = ? WHERE id = ?').run(analysis, id)
}
export function deletePhoto(id: number) {
  db().prepare('DELETE FROM photos WHERE id = ?').run(id)
}

// -------------------------------- oil_events ----------------------------------
export function listOilEvents(vehicleId: number): OilEvent[] {
  return db().prepare('SELECT * FROM oil_events WHERE vehicle_id = ? ORDER BY (mileage IS NULL), mileage DESC, occurred_at DESC, id DESC')
    .all(vehicleId) as OilEvent[]
}
export function addOilEvent(e: { vehicle_id: number; quarts: number; mileage?: number | null; occurred_at?: string | null; note?: string | null }): number {
  const info = db().prepare(`
    INSERT INTO oil_events (vehicle_id, quarts, mileage, occurred_at, note)
    VALUES (@vehicle_id, @quarts, @mileage, COALESCE(@occurred_at, datetime('now')), @note)
  `).run({ mileage: null, occurred_at: null, note: null, ...e })
  return Number(info.lastInsertRowid)
}
export function getOilEvent(id: number): OilEvent | undefined {
  return db().prepare('SELECT * FROM oil_events WHERE id = ?').get(id) as OilEvent | undefined
}
export function deleteOilEvent(id: number) {
  db().prepare('DELETE FROM oil_events WHERE id = ?').run(id)
}

// ------------------------------ mileage_readings ------------------------------
export function getMileageReadings(vehicleId: number): MileageReading[] {
  return db()
    .prepare('SELECT * FROM mileage_readings WHERE vehicle_id = ? ORDER BY reading_at ASC, id ASC')
    .all(vehicleId) as MileageReading[]
}
export function addMileageReading(vehicleId: number, miles: number, source: 'user' | 'obd', note?: string | null, readingAt?: string): number {
  const info = db().prepare(`
    INSERT INTO mileage_readings (vehicle_id, miles, source, reading_at, note)
    VALUES (?, ?, ?, COALESCE(?, datetime('now')), ?)
  `).run(vehicleId, miles, source, readingAt ?? null, note ?? null)
  // keep the vehicle's cached odometer in step
  updateVehicle(vehicleId, { odometer: miles, odometer_at: readingAt ?? new Date().toISOString() })
  return Number(info.lastInsertRowid)
}

// ------------------------------------ scans -----------------------------------
export function latestScan(vehicleId: number): Scan | undefined {
  const r = db()
    .prepare('SELECT * FROM scans WHERE vehicle_id = ? ORDER BY scanned_at DESC, id DESC LIMIT 1')
    .get(vehicleId) as Scan | undefined
  return r ? { ...r, monitors: parse(r.monitors), raw_meta: parse(r.raw_meta) } : undefined
}
export function listScans(vehicleId: number, limit = 12): Scan[] {
  return db().prepare('SELECT * FROM scans WHERE vehicle_id = ? ORDER BY scanned_at DESC, id DESC LIMIT ?').all(vehicleId, limit) as Scan[]
}
/** Find a prior import of the same drive — same start timestamp, else same source filename.
 *  Keeps re-dropping a log (e.g. via the iCloud folder) idempotent instead of double-posting. */
export function findImportedScan(vehicleId: number, scannedAt: string | null, source: string): Scan | undefined {
  if (scannedAt) {
    const byTime = db().prepare(`SELECT * FROM scans WHERE vehicle_id=? AND protocol='import' AND scanned_at=? LIMIT 1`).get(vehicleId, scannedAt) as Scan | undefined
    if (byTime) return byTime
  }
  return db().prepare(`SELECT * FROM scans WHERE vehicle_id=? AND protocol='import' AND raw_meta LIKE ? ORDER BY id DESC LIMIT 1`)
    .get(vehicleId, `%"source":"${source}"%`) as Scan | undefined
}
export function dtcEventsForScan(scanId: number): DtcEvent[] {
  const rows = db().prepare('SELECT * FROM dtc_events WHERE scan_id = ? ORDER BY code').all(scanId) as DtcEvent[]
  return rows.map((r) => ({ ...r, freeze_frame: parse(r.freeze_frame) }))
}
export function snapshotsForScan(scanId: number): LiveSnapshot[] {
  return db().prepare('SELECT * FROM live_snapshots WHERE scan_id = ? ORDER BY id').all(scanId) as LiveSnapshot[]
}
export function addScan(s: {
  vehicle_id: number; scanned_at?: string | null; mileage?: number | null
  protocol?: string | null; mil_on?: number; monitors?: unknown; raw_meta?: unknown
}): number {
  const info = db().prepare(`
    INSERT INTO scans (vehicle_id, scanned_at, mileage, protocol, mil_on, monitors, raw_meta)
    VALUES (@vehicle_id, COALESCE(@scanned_at, datetime('now')), @mileage, @protocol, @mil_on, @monitors, @raw_meta)
  `).run({
    vehicle_id: s.vehicle_id, scanned_at: s.scanned_at ?? null, mileage: s.mileage ?? null,
    protocol: s.protocol ?? null, mil_on: s.mil_on ?? 0,
    monitors: serialize(s.monitors) ?? null, raw_meta: serialize(s.raw_meta) ?? null,
  })
  return Number(info.lastInsertRowid)
}
export function addDtcEvent(d: {
  scan_id: number; vehicle_id: number; code: string; kind: string
  description?: string | null; freeze_frame?: unknown; mileage?: number | null
}): void {
  db().prepare(`
    INSERT INTO dtc_events (scan_id, vehicle_id, code, kind, description, freeze_frame, mileage)
    VALUES (@scan_id, @vehicle_id, @code, @kind, @description, @freeze_frame, @mileage)
  `).run({
    scan_id: d.scan_id, vehicle_id: d.vehicle_id, code: d.code, kind: d.kind,
    description: d.description ?? null, freeze_frame: serialize(d.freeze_frame) ?? null, mileage: d.mileage ?? null,
  })
}
export function addSnapshot(sn: {
  scan_id: number; vehicle_id: number; pid?: string | null; name: string; value: number | null; unit?: string | null
}): void {
  db().prepare(`
    INSERT INTO live_snapshots (scan_id, vehicle_id, pid, name, value, unit)
    VALUES (@scan_id, @vehicle_id, @pid, @name, @value, @unit)
  `).run({ scan_id: sn.scan_id, vehicle_id: sn.vehicle_id, pid: sn.pid ?? null, name: sn.name, value: sn.value, unit: sn.unit ?? null })
}

// ----------------------------------- alerts -----------------------------------
function hydrateAlert(r: Alert): Alert { return r }
export function getActiveAlert(vehicleId: number, source: string, refKey: string): Alert | undefined {
  return db().prepare(`
    SELECT * FROM alerts WHERE vehicle_id = ? AND source = ? AND ref_key = ?
      AND state IN ('open','snoozed') ORDER BY id DESC LIMIT 1
  `).get(vehicleId, source, refKey) as Alert | undefined
}
export function listActiveAlerts(vehicleId: number): Alert[] {
  return (db().prepare(`SELECT * FROM alerts WHERE vehicle_id = ? AND state IN ('open','snoozed')`)
    .all(vehicleId) as Alert[]).map(hydrateAlert)
}
export function listAlerts(vehicleId: number, states?: string[]): Alert[] {
  if (states && states.length) {
    const ph = states.map(() => '?').join(',')
    return db().prepare(`SELECT * FROM alerts WHERE vehicle_id = ? AND state IN (${ph}) ORDER BY updated_at DESC`)
      .all(vehicleId, ...states) as Alert[]
  }
  return db().prepare('SELECT * FROM alerts WHERE vehicle_id = ? ORDER BY updated_at DESC').all(vehicleId) as Alert[]
}
export function getAlert(id: number): Alert | undefined {
  return db().prepare('SELECT * FROM alerts WHERE id = ?').get(id) as Alert | undefined
}
export function insertAlert(a: {
  vehicle_id: number; source: string; ref_key: string; severity: string
  title: string; why: string; due_miles: number | null; due_at: string | null
}): number {
  const info = db().prepare(`
    INSERT INTO alerts (vehicle_id, source, ref_key, severity, title, why, due_miles, due_at, state)
    VALUES (@vehicle_id, @source, @ref_key, @severity, @title, @why, @due_miles, @due_at, 'open')
  `).run(a)
  return Number(info.lastInsertRowid)
}
export function updateAlert(id: number, fields: Partial<Alert>) {
  update('alerts', id, { ...fields, updated_at: new Date().toISOString() } as Record<string, unknown>, [
    'severity', 'title', 'why', 'due_miles', 'due_at', 'state', 'snooze_until', 'updated_at',
  ])
}

// ------------------------------------ flags -----------------------------------
export function listOpenFlags(vehicleId: number): Flag[] {
  return db().prepare(`SELECT * FROM flags WHERE vehicle_id = ? AND state = 'open' ORDER BY id`).all(vehicleId) as Flag[]
}
export function getFlag(id: number): Flag | undefined {
  return db().prepare('SELECT * FROM flags WHERE id = ?').get(id) as Flag | undefined
}
export function upsertFlag(f: {
  vehicle_id: number; kind: string; ref_key: string; severity: string
  title: string; why?: string | null; source_url?: string | null
}): void {
  db().prepare(`
    INSERT INTO flags (vehicle_id, kind, ref_key, severity, title, why, source_url)
    VALUES (@vehicle_id, @kind, @ref_key, @severity, @title, @why, @source_url)
    ON CONFLICT(vehicle_id, kind, ref_key) DO UPDATE SET
      severity = excluded.severity, title = excluded.title,
      why = excluded.why, source_url = excluded.source_url
  `).run({ why: null, source_url: null, ...f })
}
export function resolveFlagByRef(vehicleId: number, kind: string, refKey: string): void {
  db().prepare(`UPDATE flags SET state = 'resolved' WHERE vehicle_id = ? AND kind = ? AND ref_key = ?`).run(vehicleId, kind, refKey)
}

// --------------------------------- readiness ----------------------------------
export function saveReadiness(vehicleId: number, score: number, breakdown: unknown) {
  db().prepare('INSERT INTO readiness_scores (vehicle_id, score, breakdown) VALUES (?, ?, ?)')
    .run(vehicleId, score, serialize(breakdown))
}
export function latestReadiness(vehicleId: number): Readiness | undefined {
  const r = db().prepare('SELECT * FROM readiness_scores WHERE vehicle_id = ? ORDER BY scored_at DESC, id DESC LIMIT 1')
    .get(vehicleId) as { score: number; breakdown: string; scored_at: string } | undefined
  if (!r) return undefined
  const breakdown = (parse(r.breakdown) as Readiness['breakdown']) ?? []
  return { score: r.score, band: band(r.score), breakdown, scored_at: r.scored_at }
}
