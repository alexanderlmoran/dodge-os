import * as repo from '../server/repo'
import type { DesiredAlert } from '../types'

/**
 * Open flags (recalls, diagnosed-but-not-done repairs, notes) → alerts.
 * The alert's `source` IS the flag kind, so resolving routes back to the right flag.
 */
export function computeFlagAlerts(vehicleId: number): DesiredAlert[] {
  return repo.listOpenFlags(vehicleId).map((f) => ({
    source: f.kind,
    ref_key: f.ref_key,
    severity: f.severity,
    title: f.title,
    why: f.why ?? '',
    due_miles: null,
    due_at: null,
    weight: f.kind === 'recall' ? 6 : 8,
  }))
}
