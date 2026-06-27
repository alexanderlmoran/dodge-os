import type { Expense, FuelEvent, MonthSpend } from './types'

// Maintenance + fuel spending bucketed by month, with a running cumulative — the lifecycle of
// what the car costs over time. Undated rows are dropped (can't place them on the timeline).
export function spendingTimeline(expenses: Expense[], fuel: FuelEvent[], now: Date = new Date()): MonthSpend[] {
  const byMonth = new Map<string, { maintenance: number; fuel: number }>()
  const bump = (date: string | null, key: 'maintenance' | 'fuel', amt: number) => {
    if (!date) return
    // date-only strings parse as UTC midnight; pin to local so a day-1 spend stays in its month
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00` : date)
    if (isNaN(d.getTime())) return
    const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const cur = byMonth.get(m) ?? { maintenance: 0, fuel: 0 }
    cur[key] += amt
    byMonth.set(m, cur)
  }
  for (const e of expenses) bump(e.spent_at, 'maintenance', e.amount)
  for (const f of fuel) bump(f.occurred_at, 'fuel', f.cost)

  const months = [...byMonth.keys()].sort()
  if (!months.length) return []
  // fill gaps so the chart has a continuous monthly axis from first spend → now
  const [y0, m0] = months[0].split('-').map(Number)
  const out: MonthSpend[] = []
  let cumulative = 0
  let y = y0, m = m0
  const endY = now.getFullYear(), endM = now.getMonth() + 1
  while (y < endY || (y === endY && m <= endM)) {
    const key = `${y}-${String(m).padStart(2, '0')}`
    const b = byMonth.get(key) ?? { maintenance: 0, fuel: 0 }
    const total = Math.round((b.maintenance + b.fuel) * 100) / 100
    cumulative = Math.round((cumulative + total) * 100) / 100
    out.push({ month: key, maintenance: Math.round(b.maintenance * 100) / 100, fuel: Math.round(b.fuel * 100) / 100, total, cumulative })
    m++; if (m > 12) { m = 1; y++ }
    if (out.length > 240) break // safety
  }
  return out
}
