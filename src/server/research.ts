import * as repo from './repo'

// Free, authoritative US government sources — no API key required.
const VPIC = 'https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/'
const RECALLS = 'https://api.nhtsa.gov/recalls/recallsByVehicle'

const titleCase = (s: string) => s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())

/** Decode a VIN via NHTSA vPIC and write the authoritative specs onto the vehicle record. */
export async function decodeVin(vehicleId: number, vin: string): Promise<Record<string, string> | null> {
  const r = await fetch(`${VPIC}${encodeURIComponent(vin)}?format=json`)
  const v = (await r.json())?.Results?.[0] as Record<string, string> | undefined
  if (!v || v.ErrorCode?.split(' ')[0] === '11') return null // 11 = not decodable
  const num = (x?: string) => (x && /^\d+$/.test(x) ? Number(x) : undefined)
  repo.updateVehicle(vehicleId, {
    vin,
    year: num(v.ModelYear),
    make: v.Make ? titleCase(v.Make) : undefined,
    model: v.Model || undefined,
    trim: v.Trim || undefined,
    drivetrain: v.DriveType?.includes('RWD') ? 'RWD' : v.DriveType || undefined,
  })
  return v
}

/** Pull open recall campaigns for a model and upsert them as `recall` flags (→ alerts). */
export async function fetchRecalls(vehicleId: number, make: string, model: string, year: number): Promise<number> {
  const url = `${RECALLS}?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&modelYear=${year}`
  const data = await fetch(url).then((r) => r.json())
  const results: any[] = data?.results ?? []
  for (const rc of results) {
    const comp = rc.Component || 'Recall'
    const safety = /air bag|brake|steering|fuel|seat belt|fire/i.test(comp)
    repo.upsertFlag({
      vehicle_id: vehicleId,
      kind: 'recall',
      ref_key: rc.NHTSACampaignNumber || comp,
      severity: safety ? 'critical' : 'pending',
      title: `Recall: ${comp.split(':')[0]}`,
      why: `[${rc.NHTSACampaignNumber}] ${(rc.Summary || '').slice(0, 240)} — free dealer remedy; verify status by VIN.`,
      source_url: `https://www.nhtsa.gov/recalls?nhtsaId=${rc.NHTSACampaignNumber}`,
    })
  }
  return results.length
}
