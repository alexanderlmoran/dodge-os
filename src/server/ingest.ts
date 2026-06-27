import * as repo from './repo'
import { parseObdLog, type ParsedLog } from './import-log'
import { recompute } from '../alerts'
import { currentMileage } from '../mileage'

/** Parse an OBD log + write it to the DB as a scan (DTCs + live snapshots). Shared by the
 *  upload endpoint and the watched-folder importer. */
export function ingestLog(vehicleId: number, filename: string, text: string):
  { ok: true; parsed: ParsedLog; scanId: number; duplicate?: boolean } | { ok: false; parsed: ParsedLog } {
  const parsed = parseObdLog(text, filename)
  if (!parsed.samples.length && !parsed.dtcs.length && !parsed.vin) return { ok: false, parsed }

  // Idempotent import: the same drive (same start timestamp / source file) shouldn't double-post.
  const dup = repo.findImportedScan(vehicleId, parsed.sampledAt ?? null, filename)
  if (dup) return { ok: true, parsed, scanId: dup.id, duplicate: true }

  const v = repo.getVehicle(vehicleId)
  const est = v ? currentMileage(v, repo.getMileageReadings(vehicleId)) : null

  // Auto-update the odometer from this drive so you don't hand-enter it: prefer the odometer PID
  // if the log reports it (authoritative); else accumulate the drive's distance onto the last
  // KNOWN reading (anchor on the actual reading, not the projection, to avoid drift). Dated to the
  // drive so the mileage model re-anchors here. Guarded so it only moves forward and sanely.
  const anchor = est?.asOfMiles ?? v?.odometer ?? null
  let odoFromDrive: number | null = null
  if (parsed.odometer != null && parsed.odometer > 0) odoFromDrive = Math.round(parsed.odometer)
  else if (anchor != null && parsed.trip?.distanceMi != null && parsed.trip.distanceMi > 0) odoFromDrive = Math.round(anchor + parsed.trip.distanceMi)
  const odoValid = odoFromDrive != null && anchor != null && odoFromDrive > anchor && odoFromDrive - anchor < 2000
  const mileage = odoValid ? odoFromDrive! : (est?.miles ?? 0)

  const scanId = repo.addScan({
    vehicle_id: vehicleId, scanned_at: parsed.sampledAt ?? null, mileage, protocol: 'import',
    mil_on: parsed.mil ? 1 : 0, raw_meta: { source: filename, matched: parsed.matched, rows: parsed.rows, trip: parsed.trip ?? null },
  })
  for (const code of parsed.dtcs) repo.addDtcEvent({ scan_id: scanId, vehicle_id: vehicleId, code, kind: 'stored', mileage })
  for (const s of parsed.samples) repo.addSnapshot({ scan_id: scanId, vehicle_id: vehicleId, name: s.name, value: s.value, unit: s.unit ?? null })
  if (parsed.vin && !v?.vin) repo.updateVehicle(vehicleId, { vin: parsed.vin })
  if (odoValid) repo.addMileageReading(vehicleId, odoFromDrive!, 'obd', `auto from drive ${filename}`, parsed.sampledAt ?? undefined)

  recompute(vehicleId)
  return { ok: true, parsed, scanId }
}
