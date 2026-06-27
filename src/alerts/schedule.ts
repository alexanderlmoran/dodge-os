import type { Vehicle, MaintenanceItem, ServiceLogEntry, DesiredAlert, ItemStatus } from '../types'
import { fmtDate } from '../util'

const DAY = 86_400_000

export function addMonths(dateIso: string, months: number): string {
  const d = new Date(dateIso)
  d.setMonth(d.getMonth() + months)
  return d.toISOString()
}

export interface ScheduleCtx {
  vehicle: Vehicle
  items: MaintenanceItem[]
  latestServiceFor: (key: string) => ServiceLogEntry | undefined
  currentMiles: number
  dailyRate: number
  /** Fixed baseline used when an item has no logged service yet (earliest mileage reading). */
  anchorMiles: number
  anchorDate: string
  now?: Date
}

/**
 * Evaluate every maintenance item against current mileage + time.
 * Returns per-item status (for the table) and the alerts the schedule engine wants to raise.
 *
 * Baseline rule: an item with no service history is anchored to the setup baseline
 * (`anchorMiles`/`anchorDate`) — a *fixed* point — so a high-mileage used car doesn't
 * instantly read as "60k mi overdue". Log a real last-done to refine.
 */
export function computeSchedule(ctx: ScheduleCtx): { statuses: ItemStatus[]; alerts: DesiredAlert[] } {
  const now = ctx.now ?? new Date()
  const statuses: ItemStatus[] = []
  const alerts: DesiredAlert[] = []

  for (const item of ctx.items) {
    const svc = ctx.latestServiceFor(item.key)
    const assumed = !svc
    const fromMileage = svc?.mileage ?? ctx.anchorMiles
    const fromDate = svc?.performed_at ?? ctx.anchorDate

    const nextMiles = item.interval_miles != null ? fromMileage + item.interval_miles : null
    const nextDate = item.interval_months != null ? addMonths(fromDate, item.interval_months) : null
    const milesRemaining = nextMiles != null ? nextMiles - ctx.currentMiles : null
    const daysRemaining = nextDate != null ? (new Date(nextDate).getTime() - now.getTime()) / DAY : null

    const milesDue = milesRemaining != null && milesRemaining <= 0
    const timeDue = daysRemaining != null && daysRemaining <= 0
    const due = milesDue || timeDue
    const milesUpcoming = milesRemaining != null && milesRemaining > 0 && milesRemaining <= 500
    const timeUpcoming = daysRemaining != null && daysRemaining > 0 && daysRemaining <= 30

    let status: ItemStatus['status'] = 'ok'
    if (due) status = 'overdue'
    else if (milesUpcoming || timeUpcoming) status = 'upcoming'

    // Projected due date = soonest of the time interval and the mileage interval (at current rate).
    let projected: string | null = null
    const cands: number[] = []
    if (nextDate) cands.push(new Date(nextDate).getTime())
    if (milesRemaining != null && milesRemaining > 0 && ctx.dailyRate > 0) {
      cands.push(now.getTime() + (milesRemaining / ctx.dailyRate) * DAY)
    }
    if (cands.length) projected = new Date(Math.min(...cands)).toISOString()

    statuses.push({
      item,
      lastMileage: svc?.mileage ?? (assumed ? ctx.anchorMiles : null),
      lastDate: svc?.performed_at ?? (assumed ? ctx.anchorDate : null),
      nextMiles,
      nextDate,
      milesRemaining: milesRemaining != null ? Math.round(milesRemaining) : null,
      daysRemaining: daysRemaining != null ? Math.round(daysRemaining) : null,
      status,
      assumed,
      projectedDueDate: projected,
    })

    if (status === 'overdue') {
      const pctPast = item.interval_miles ? Math.max(0, -(milesRemaining ?? 0)) / item.interval_miles : 0
      const critical = item.severity_weight >= 7 || pctPast > 0.2 || (daysRemaining != null && daysRemaining < -30)
      alerts.push({
        source: 'schedule', ref_key: item.key, severity: critical ? 'critical' : 'pending',
        title: `${item.label} overdue`,
        why: overdueWhy(milesDue, timeDue, milesRemaining, daysRemaining, nextMiles, nextDate, ctx.currentMiles),
        due_miles: nextMiles, due_at: nextDate, weight: item.severity_weight,
      })
    } else if (status === 'upcoming') {
      alerts.push({
        source: 'schedule', ref_key: item.key, severity: 'upcoming',
        title: `${item.label} due soon`,
        why: upcomingWhy(milesUpcoming, timeUpcoming, milesRemaining, daysRemaining, nextMiles, nextDate),
        due_miles: nextMiles, due_at: nextDate, weight: item.severity_weight,
      })
    }
  }

  return { statuses, alerts }
}

function overdueWhy(
  milesDue: boolean, timeDue: boolean, milesRem: number | null, daysRem: number | null,
  nextMiles: number | null, nextDate: string | null, cur: number,
): string {
  const p: string[] = []
  if (milesDue && nextMiles != null) p.push(`${Math.round(-(milesRem ?? 0)).toLocaleString()} mi past (due at ${nextMiles.toLocaleString()} mi)`)
  if (timeDue && nextDate) p.push(`${Math.round(-(daysRem ?? 0))} days past (due ${fmtDate(nextDate)})`)
  return `${p.join('; ')} — now ~${Math.round(cur).toLocaleString()} mi`
}

function upcomingWhy(
  milesUp: boolean, timeUp: boolean, milesRem: number | null, daysRem: number | null,
  nextMiles: number | null, nextDate: string | null,
): string {
  const p: string[] = []
  if (milesUp && nextMiles != null) p.push(`${Math.round(milesRem ?? 0).toLocaleString()} mi to go (at ${nextMiles.toLocaleString()} mi)`)
  if (timeUp && nextDate) p.push(`due ${fmtDate(nextDate)} (${Math.round(daysRem ?? 0)} d)`)
  return p.join('; ') || 'approaching interval'
}
