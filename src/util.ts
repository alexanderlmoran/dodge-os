// Small shared helpers used by both the server and the alert engines.
import type { LiveSnapshot } from './types'

/** A scan snapshot's value by name regex (one canonical row per PID after import). Single source
 *  used by the dashboard payload, the grade engine, and the UI so matching never drifts. */
export function snapValue(snaps: LiveSnapshot[], re: RegExp): number | null {
  return snaps.find((s) => re.test(s.name ?? ''))?.value ?? null
}

export function band(score: number): string {
  if (score >= 90) return 'healthy'
  if (score >= 70) return 'watch'
  if (score >= 50) return 'attention'
  return 'service now'
}

export function fmtMiles(n: number): string {
  return `${Math.round(n).toLocaleString('en-US')} mi`
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
