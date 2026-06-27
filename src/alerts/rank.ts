import type { Alert, Severity } from '../types'

const ORDER: Record<Severity, number> = { critical: 0, pending: 1, upcoming: 2, info: 3 }
export function severityRank(s: Severity): number { return ORDER[s] ?? 9 }

/** Inbox ordering: severity tier, then soonest due (date, then miles). */
export function compareAlerts(a: Alert, b: Alert): number {
  const d = severityRank(a.severity) - severityRank(b.severity)
  if (d) return d
  const ad = a.due_at ? new Date(a.due_at).getTime() : Infinity
  const bd = b.due_at ? new Date(b.due_at).getTime() : Infinity
  if (ad !== bd) return ad - bd
  return (a.due_miles ?? Infinity) - (b.due_miles ?? Infinity)
}
