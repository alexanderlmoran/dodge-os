import type { FuelEvent, FuelStatus } from './types'

const DAY = 86_400_000
const round = (n: number, p = 2) => Math.round(n * 10 ** p) / 10 ** p
const money = (n: number) => `$${round(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * Gas spending from logged fill-ups: how much / how often you pay, fuel $/mi, and MPG.
 * `events` = fuel_events; `currentMiles` for projection; `tankPct` = latest scan fuel level.
 */
export function computeFuel(events: FuelEvent[], _currentMiles: number, tankPct: number | null): FuelStatus {
  const evs = [...events].sort((a, b) => {
    // date-primary (always present) so the order is transitive; mileage only tiebreaks same-day fills
    const t = new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime()
    return t !== 0 ? t : (a.mileage ?? 0) - (b.mileage ?? 0)
  })
  const totalSpend = round(evs.reduce((s, e) => s + e.cost, 0))
  const fills = evs.length
  const avgFill = fills ? round(totalSpend / fills) : null

  // cadence + weekly spend from the date span
  const first = evs[0], last = evs[evs.length - 1]
  const spanDays = fills >= 2 ? (new Date(last.occurred_at).getTime() - new Date(first.occurred_at).getTime()) / DAY : 0
  const perWeek = spanDays > 0 ? round((totalSpend / spanDays) * 7) : null
  const daysBetween = spanDays > 0 ? round(spanDays / (fills - 1), 1) : null
  const nextFillDate = daysBetween != null ? new Date(new Date(last.occurred_at).getTime() + daysBetween * DAY).toISOString() : null

  // MPG (tank-to-tank) + fuel $/mi from mileage between fills. Keep MPG miles separate: only
  // segments whose closing fill logged gallons count, else miles÷partial-gallons inflates MPG.
  let milesCost = 0, costBetween = 0, milesMpg = 0, gallonsBetween = 0
  for (let i = 1; i < evs.length; i++) {
    if (evs[i].mileage != null && evs[i - 1].mileage != null) {
      const mi = evs[i].mileage! - evs[i - 1].mileage!
      if (mi > 0) {
        milesCost += mi; costBetween += evs[i].cost
        if (evs[i].gallons != null) { milesMpg += mi; gallonsBetween += evs[i].gallons! }
      }
    }
  }
  const avgMpg = gallonsBetween > 0 ? round(milesMpg / gallonsBetween, 1) : null
  const perMile = milesCost > 0 ? round(costBetween / milesCost) : null

  return {
    totalSpend, fills, perWeek, perMile, avgMpg, avgFill, daysBetween, nextFillDate, tankPct,
    lastFill: last ? { occurred_at: last.occurred_at, cost: last.cost, mileage: last.mileage } : null,
    note: readout(fills, perWeek, avgMpg, daysBetween),
    events: evs.reverse().slice(0, 12), // newest first for display
  }
}

function readout(fills: number, perWeek: number | null, avgMpg: number | null, daysBetween: number | null): string {
  if (!fills) return 'Log a fill-up (date · $ · mileage) to track how much and how often you pay for gas.'
  const p: string[] = []
  if (perWeek != null) p.push(`~${money(perWeek)}/week on gas`)
  if (daysBetween != null) p.push(`filling about every ${Math.round(daysBetween)} days`)
  if (avgMpg != null) p.push(`${avgMpg} mpg`)
  return p.length ? p.join(' · ') + '.' : `${fills} fill-up${fills > 1 ? 's' : ''} logged — add a couple more (with mileage) for weekly spend + MPG.`
}
