import type { Scan, DtcEvent, LiveSnapshot, DesiredAlert } from '../types'

// Powertrain/safety codes that warrant `critical` even before context.
// Exported so the scan grader (grade.ts) shares one definition — revise the list here only.
export function isCriticalCode(code: string): boolean {
  if (/^P03\d\d$/.test(code)) return true // misfire family P0300–P03xx
  const critical = ['P0217', 'P0118', 'P0128', 'P0011', 'P0014'] // overheat / cam-timing (Pentastar-relevant)
  return critical.includes(code)
}

/**
 * Car-reported alerts from the most recent scan. Returns [] when no scan exists yet
 * (the maintenance brain works without a connection). Wired to live data once Scan-now lands.
 */
export function computeFaultAlerts(args: {
  scan: Scan | undefined
  dtcs: DtcEvent[]
  snapshots: LiveSnapshot[]
}): DesiredAlert[] {
  const { scan, dtcs, snapshots } = args
  if (!scan) return []
  const out: DesiredAlert[] = []

  if (scan.mil_on) {
    out.push({
      source: 'car', ref_key: 'MIL', severity: 'critical',
      title: 'Check engine light on',
      why: 'Malfunction Indicator Lamp is on — at least one emissions fault is active.',
      due_miles: null, due_at: null, weight: 10,
    })
  }

  for (const d of dtcs) {
    let severity: DesiredAlert['severity'] = 'pending'
    if (d.kind === 'stored') severity = isCriticalCode(d.code) ? 'critical' : 'pending'
    out.push({
      source: 'car', ref_key: d.code, severity,
      title: `${d.code} (${d.kind})`,
      why: d.description ?? 'Diagnostic trouble code present.',
      due_miles: null, due_at: null, weight: severity === 'critical' ? 9 : 7,
    })
  }

  // Live-snapshot red flags (the fuel-trim watch is the direct oil-consumption tie-in).
  const find = (needle: string) => snapshots.find((s) => (s.name || '').toLowerCase().includes(needle))
  const coolant = find('coolant')
  if (coolant?.value != null && coolant.value > 110) {
    out.push({
      source: 'car', ref_key: 'COOLANT_HIGH', severity: 'critical',
      title: 'Coolant temperature high',
      why: `Coolant at ${coolant.value}°C in the last scan (over ~110°C).`,
      due_miles: null, due_at: null, weight: 9,
    })
  }
  const ltft = find('long term fuel trim') ?? find('ltft')
  if (ltft?.value != null && Math.abs(ltft.value) > 10) {
    out.push({
      source: 'car', ref_key: 'LTFT_OOB', severity: 'pending',
      title: 'Fuel trim out of range',
      why: `Long-term fuel trim ${ltft.value}% (outside ±10%) — possible lean/vacuum condition.`,
      due_miles: null, due_at: null, weight: 7,
    })
  }

  return out
}
