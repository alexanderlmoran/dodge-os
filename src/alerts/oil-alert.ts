import type { OilStatus, DesiredAlert } from '../types'

/** Raise an alert when measured oil consumption is high — the core thing this app watches. */
export function computeOilAlerts(oil: OilStatus): DesiredAlert[] {
  if (oil.band !== 'high' || oil.ratePer1k == null) return []
  return [{
    source: 'car', ref_key: 'OIL_CONSUMPTION', severity: 'pending',
    title: 'Oil consumption high',
    why: `${oil.ratePer1k} qt/1,000 mi since the last change (≈ 1 qt every ${Math.round(1000 / oil.ratePer1k).toLocaleString()} mi). Keep it topped off; the PCV / valve-cover / oil-filter-housing job is the likely fix.`,
    due_miles: null, due_at: null, weight: 7,
  }]
}
