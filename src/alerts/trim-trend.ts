import type { LiveSnapshot, DesiredAlert } from '../types'
import { snapValue } from '../util'

const round1 = (n: number) => Math.round(n * 10) / 10
const sign = (n: number) => (n > 0 ? '+' : '')

// Worst-bank long-term fuel trim (signed) for one scan's snapshots.
function worstLtft(snaps: LiveSnapshot[]): number | null {
  const vals = [snapValue(snaps, /long term fuel trim bank 1/i), snapValue(snaps, /long term fuel trim bank 2/i)]
    .filter((x): x is number => x != null)
  return vals.length ? vals.reduce((m, x) => (Math.abs(x) > Math.abs(m) ? x : m)) : null
}

/**
 * Early-warning: long-term fuel trim drifting worse across recent scans — before it breaches
 * ±10% (which the fault engine already flags). `scans` newest-first, each with its snapshots.
 * This is the oil-consumption tie-in: a worsening lean/rich trend is the leading indicator.
 */
export function computeTrimTrend(scans: { snapshots: LiveSnapshot[] }[]): DesiredAlert[] {
  const series = scans.map((s) => worstLtft(s.snapshots)).filter((x): x is number => x != null)
  if (series.length < 3) return []

  const latest = series[0]
  const prior = series.slice(1)
  const priorMean = prior.reduce((s, x) => s + x, 0) / prior.length // signed, so a lean→rich flip reads correctly
  const worsenedBy = Math.abs(latest) - Math.abs(priorMean)

  // The trim magnitude grew by ≥3 pts AND is now meaningfully off zero, but not yet the ±10%
  // the fault engine owns. Direction (richer/leaner) follows the latest scan's actual sign.
  if (worsenedBy < 3 || Math.abs(latest) < 4 || Math.abs(latest) > 10) return []
  return [{
    source: 'car', ref_key: 'TRIM_DRIFT', severity: 'pending',
    title: 'Fuel trims drifting',
    why: `Long-term fuel trim is now ${sign(latest)}${round1(latest)}% (worst bank), vs ~${sign(priorMean)}${round1(priorMean)}% across prior scans — trending ${latest < 0 ? 'richer' : 'leaner'}. Early sign of a developing ${latest < 0 ? 'rich (PCV / injector)' : 'lean (vacuum / fuel)'} condition; keep logging drives.`,
    due_miles: null, due_at: null, weight: 6,
  }]
}
