import * as repo from '../server/repo'
import { currentMileage } from '../mileage'
import { computeSchedule } from './schedule'
import { computeFaultAlerts } from './faults'
import { computeFlagAlerts } from './flags'
import { computeReadiness } from './readiness'
import { compareAlerts } from './rank'
import { computeFinances } from '../finances'
import { computeFuel } from '../fuel'
import { spendingTimeline } from '../spending'
import { snapValue } from '../util'
import { computeOil } from '../oil'
import { computeOilAlerts } from './oil-alert'
import { computeTrimTrend } from './trim-trend'
import type { DesiredAlert, DashboardPayload, MaintenanceItem, Vehicle, MileageReading, Trip } from '../types'

const DAY = 86_400_000

interface Loaded {
  vehicle: Vehicle
  items: MaintenanceItem[]
  readings: MileageReading[]
  anchorMiles: number
  anchorDate: string
}

function load(vehicleId: number): Loaded | null {
  const vehicle = repo.getVehicle(vehicleId)
  if (!vehicle) return null
  const items = repo.getItems(vehicleId)
  const readings = repo.getMileageReadings(vehicleId)
  const first = readings[0] // earliest (repo orders asc)
  const anchorMiles = first?.miles ?? vehicle.odometer ?? 0
  const anchorDate = first?.reading_at ?? vehicle.in_service_date ?? vehicle.created_at
  return { vehicle, items, readings, anchorMiles, anchorDate }
}

/** Recompute both engines + the readiness score and persist them (idempotent, all-SQLite). */
export function recompute(vehicleId: number): void {
  const ld = load(vehicleId)
  if (!ld) return
  const est = currentMileage(ld.vehicle, ld.readings)
  const enabled = ld.items.filter((i) => i.enabled)

  const sched = computeSchedule({
    vehicle: ld.vehicle, items: enabled,
    latestServiceFor: (k) => repo.latestServiceForKey(vehicleId, k),
    currentMiles: est.miles, dailyRate: est.dailyRate,
    anchorMiles: ld.anchorMiles, anchorDate: ld.anchorDate,
  })

  const scan = repo.latestScan(vehicleId)
  const dtcs = scan ? repo.dtcEventsForScan(scan.id) : []
  const snaps = scan ? repo.snapshotsForScan(scan.id) : []
  const faults = computeFaultAlerts({ scan, dtcs, snapshots: snaps })
  const flags = computeFlagAlerts(vehicleId)
  const oil = computeOil(repo.servicesForKey(vehicleId, 'engine_oil'), repo.listOilEvents(vehicleId), est.miles)
  const oilAlerts = computeOilAlerts(oil)
  const recentScans = repo.listScans(vehicleId, 6).map((s) => ({ snapshots: repo.snapshotsForScan(s.id) }))
  const trimAlerts = computeTrimTrend(recentScans)

  persist(vehicleId, [...sched.alerts, ...faults, ...flags, ...oilAlerts, ...trimAlerts])

  const lastScanAgeDays = scan ? (Date.now() - new Date(scan.scanned_at).getTime()) / DAY : null
  const readiness = computeReadiness({ scheduleAlerts: sched.alerts, faultAlerts: faults, flagAlerts: flags, scan, snapshots: snaps, lastScanAgeDays })
  repo.saveReadiness(vehicleId, readiness.score, readiness.breakdown)
}

/** Upsert desired alerts by (source, ref_key), preserving user state; auto-resolve the rest. */
function persist(vehicleId: number, desired: DesiredAlert[]): void {
  const active = repo.listActiveAlerts(vehicleId)
  const seen = new Set<string>()
  const nowMs = Date.now()

  for (const d of desired) {
    seen.add(`${d.source}|${d.ref_key}`)
    const ex = repo.getActiveAlert(vehicleId, d.source, d.ref_key)
    if (ex) {
      const reopen = ex.state === 'snoozed' && ex.snooze_until != null && new Date(ex.snooze_until).getTime() <= nowMs
      repo.updateAlert(ex.id, {
        severity: d.severity, title: d.title, why: d.why, due_miles: d.due_miles, due_at: d.due_at,
        ...(reopen ? { state: 'open', snooze_until: null } : {}),
      })
    } else {
      repo.insertAlert({
        vehicle_id: vehicleId, source: d.source, ref_key: d.ref_key, severity: d.severity,
        title: d.title, why: d.why, due_miles: d.due_miles, due_at: d.due_at,
      })
    }
  }

  // Anything still active but no longer desired → the condition cleared (e.g. service logged).
  for (const a of active) {
    if (!seen.has(`${a.source}|${a.ref_key}`)) repo.updateAlert(a.id, { state: 'resolved' })
  }
}

/** Everything the dashboard needs. (Call recompute() first to refresh persisted state.) */
export function getDashboard(vehicleId: number): DashboardPayload | null {
  const ld = load(vehicleId)
  if (!ld) return null
  const est = currentMileage(ld.vehicle, ld.readings)

  const sched = computeSchedule({
    vehicle: ld.vehicle, items: ld.items.filter((i) => i.enabled),
    latestServiceFor: (k) => repo.latestServiceForKey(vehicleId, k),
    currentMiles: est.miles, dailyRate: est.dailyRate,
    anchorMiles: ld.anchorMiles, anchorDate: ld.anchorDate,
  })

  const alerts = repo.listActiveAlerts(vehicleId).sort(compareAlerts)
  const readiness = repo.latestReadiness(vehicleId) ?? { score: 100, band: 'healthy', breakdown: [] }
  const recentServices = repo.getServiceLog(vehicleId, 50)
  const expenses = repo.listExpenses(vehicleId)
  // Earliest odometer we have on record (service history or mileage readings) → miles tracked → $/mi.
  const serviceMiles = repo.getServiceLog(vehicleId, 500).map((s) => s.mileage).filter((m): m is number => m != null)
  const earliestMileage = Math.min(est.miles, ...serviceMiles, ld.readings[0]?.miles ?? est.miles)
  const finances = computeFinances(ld.vehicle, expenses, { currentMiles: est.miles, earliestMileage })
  const tripOf = (raw: unknown): Trip | null => {
    try { const m = typeof raw === 'string' ? JSON.parse(raw) : raw; return (m as { trip?: Trip } | null)?.trip ?? null } catch { return null }
  }
  const scan = repo.latestScan(vehicleId)
  const latestScan = scan
    ? { scan, dtcs: repo.dtcEventsForScan(scan.id), snapshots: repo.snapshotsForScan(scan.id), trip: tripOf(scan.raw_meta) }
    : null

  const scanHistory = repo.listScans(vehicleId, 12).map((sc) => ({
    id: sc.id, scanned_at: sc.scanned_at, mileage: sc.mileage, protocol: sc.protocol, mil_on: sc.mil_on,
    snapshots: repo.snapshotsForScan(sc.id), dtcs: repo.dtcEventsForScan(sc.id), trip: tripOf(sc.raw_meta),
  }))

  const oil = computeOil(repo.servicesForKey(vehicleId, 'engine_oil'), repo.listOilEvents(vehicleId), est.miles)
  const fuelEvents = repo.listFuelEvents(vehicleId)
  const fuel = computeFuel(fuelEvents, est.miles, latestScan ? snapValue(latestScan.snapshots, /fuel level/i) : null)
  const spendTimeline = spendingTimeline(expenses, fuelEvents)

  return {
    vehicle: ld.vehicle, mileage: est, readiness, alerts,
    items: sched.statuses, recentServices, expenses, finances, latestScan, scanHistory, oil,
    fuel, spendTimeline,
    photos: repo.listPhotos(vehicleId),
    generatedAt: new Date().toISOString(),
  }
}
