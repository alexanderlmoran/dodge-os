import type { ServiceLogEntry, OilEvent, OilStatus, OilWindow } from './types'

// Burn-rate thresholds (qt / 1,000 mi), a rule of thumb — FCA's own "acceptable" is famously
// lenient (~1 qt / 2,000 mi). For a consumption hunt: under ~0.5 is fine, over ~1 is a problem.
const GOOD = 0.5
const HIGH = 1.0

const round = (n: number, p = 2) => Math.round(n * 10 ** p) / 10 ** p

/**
 * Oil consumption from top-off events between oil changes. A "window" runs from one oil change
 * to the next (or to now); rate = quarts added in that window / miles driven × 1,000.
 * `changes` = engine_oil service-log entries; `events` = oil-added events. Both carry mileage.
 */
export function computeOil(changes: ServiceLogEntry[], events: OilEvent[], currentMiles: number): OilStatus {
  const chs = changes.filter((c) => c.mileage != null).sort((a, b) => a.mileage! - b.mileage!)
  const lastChange = chs[chs.length - 1]

  // Build windows between consecutive changes, plus the open window (last change → now).
  const bounds: { miles: number; date: string | null }[] = chs.map((c) => ({ miles: c.mileage!, date: c.performed_at }))
  const windows: OilWindow[] = []
  const quartsIn = (lo: number, hi: number | null) =>
    events.filter((e) => e.mileage != null && e.mileage >= lo && (hi == null || e.mileage < hi)).reduce((s, e) => s + e.quarts, 0)

  for (let i = 0; i < bounds.length; i++) {
    const from = bounds[i]
    const to = bounds[i + 1] ?? null // null → open window
    const toMiles = to ? to.miles : currentMiles
    const miles = toMiles - from.miles
    const quarts = quartsIn(from.miles, to ? to.miles : null)
    windows.push({
      fromMileage: from.miles, toMileage: to ? to.miles : null, fromDate: from.date,
      miles: miles > 0 ? miles : null, quarts: round(quarts), open: !to,
      ratePer1k: miles > 0 ? round((quarts / miles) * 1000) : null,
    })
  }
  windows.reverse() // newest first

  const open = windows.find((w) => w.open) ?? null
  const ratePer1k = open?.ratePer1k ?? null
  const band: OilStatus['band'] = ratePer1k == null ? 'unknown' : ratePer1k <= GOOD ? 'good' : ratePer1k <= HIGH ? 'watch' : 'high'

  return {
    ratePer1k, band,
    quartsSinceChange: open?.quarts ?? 0,
    milesSinceChange: open?.miles ?? null,
    lastChangeMileage: lastChange?.mileage ?? null,
    lastChangeDate: lastChange?.performed_at ?? null,
    note: readout(band, ratePer1k, open, lastChange, events.length),
    windows,
    events: events.slice(0, 12),
  }
}

function readout(band: OilStatus['band'], rate: number | null, open: OilWindow | null, lastChange: ServiceLogEntry | undefined, eventCount: number): string {
  if (!lastChange) return 'Log an oil change (in the schedule) to anchor consumption tracking.'
  if (rate == null) return open && open.quarts > 0
    ? `${open.quarts} qt added since the last change — add a current mileage to get a rate.`
    : 'No oil added since the last change yet. Log a top-off when you add any.'
  const per = rate > 0 ? `≈ 1 qt every ${Math.round(1000 / rate).toLocaleString()} mi` : 'none measured'
  if (band === 'good') return `Burning ${rate} qt/1k mi (${per}) — within normal. ${eventCount === 0 ? '' : 'Keep logging top-offs to watch the trend.'}`.trim()
  if (band === 'watch') return `Burning ${rate} qt/1k mi (${per}) — elevated; watch it and keep oil topped off.`
  return `Burning ${rate} qt/1k mi (${per}) — high. The PCV / valve-cover / oil-filter-housing job is the likely culprit; recheck after.`
}
