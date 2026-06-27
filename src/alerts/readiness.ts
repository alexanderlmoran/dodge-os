import type { DesiredAlert, LiveSnapshot, Scan, Readiness, ReadinessBreakdownItem } from '../types'
import { band } from '../util'

/**
 * Car Readiness 0–100 (Oura-style). Start at 100, subtract weighted, explainable penalties.
 * `breakdown` lists every applied penalty so the score is never a black box.
 */
export function computeReadiness(args: {
  scheduleAlerts: DesiredAlert[]
  faultAlerts: DesiredAlert[]
  flagAlerts: DesiredAlert[]
  scan: Scan | undefined
  snapshots: LiveSnapshot[]
  lastScanAgeDays: number | null
}): Readiness {
  const breakdown: ReadinessBreakdownItem[] = []
  const sub = (factor: string, penalty: number) => { if (penalty > 0) breakdown.push({ factor, penalty }) }

  // Car-reported
  if (args.scan?.mil_on) sub('Check engine light on', 40)
  for (const f of args.faultAlerts) {
    if (f.ref_key === 'MIL') continue // already counted
    sub(f.title, f.severity === 'critical' ? 15 : 8)
  }

  // Schedule
  for (const s of args.scheduleAlerts) {
    if (s.severity === 'upcoming') sub(s.title, 2)
    else sub(s.title, s.weight >= 7 ? 12 : 6)
  }

  // Flags (recalls / pending repairs)
  for (const f of args.flagAlerts) {
    if (f.source === 'recall') sub(f.title, f.severity === 'critical' ? 8 : 4)
    else if (f.severity === 'upcoming') sub(f.title, 2)
    else sub(f.title, f.severity === 'critical' ? 10 : 6)
  }

  // Confidence (data freshness — not health)
  if (args.lastScanAgeDays == null) sub('No live scan yet (confidence)', 5)
  else if (args.lastScanAgeDays > 90) sub('No scan in 90+ days (confidence)', 5)

  const total = breakdown.reduce((a, b) => a + b.penalty, 0)
  const score = Math.max(0, Math.min(100, 100 - total))
  return { score, band: band(score), breakdown }
}
