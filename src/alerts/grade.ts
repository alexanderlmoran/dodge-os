// Turn one scan's aggregated readings into a quick letter grade + plain-English reasoning.
// Pure + browser-safe (imports only types) so the UI can grade a scan client-side, with the
// same thresholds the fault engine uses (see faults.ts). This is about engine *health* from a
// single log — missing PIDs are noted (info), not penalized.
import type { LiveSnapshot } from '../types'
import { snapValue } from '../util'
import { isCriticalCode } from './faults'

export type GradeTone = 'good' | 'watch' | 'bad' | 'info'
export interface GradeReason { tone: GradeTone; text: string }
export interface ScanGrade { letter: string; score: number; headline: string; reasons: GradeReason[] }

const pct = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n * 10) / 10}%`
const LTFT_RE = [/long term fuel trim bank 1/i, /long term fuel trim bank 2/i]
const STFT_RE = [/short term fuel trim bank 1/i, /short term fuel trim bank 2/i]

// Coolant value normalized to °C — the importer keeps the source unit, so a Fahrenheit log
// must be converted before the metric thresholds, or a healthy 200°F reads as an overheat.
function coolantC(snaps: LiveSnapshot[]): number | null {
  const s = snaps.find((x) => /coolant/i.test(x.name ?? ''))
  if (s?.value == null) return null
  const u = s.unit ?? ''
  const fahrenheit = u.includes('℉') || (/f/i.test(u) && !/c/i.test(u) && !u.includes('℃'))
  return fahrenheit ? Math.round(((s.value - 32) * 5 / 9) * 10) / 10 : s.value
}

export function gradeScan(
  snapshots: LiveSnapshot[] = [],
  dtcs: { code: string }[] = [],
  milOn = false,
): ScanGrade {
  const reasons: GradeReason[] = []
  let score = 100

  // --- trouble codes / MIL: the loudest signal ---
  if (milOn) { score -= 40; reasons.push({ tone: 'bad', text: 'Check-engine light is ON — an emissions fault is active.' }) }
  if (dtcs.length) {
    const crit = dtcs.some((d) => isCriticalCode(d.code))
    score -= Math.min(45, dtcs.length * (crit ? 25 : 12))
    reasons.push({ tone: 'bad', text: `${dtcs.length} trouble code${dtcs.length > 1 ? 's' : ''}: ${dtcs.map((d) => d.code).join(', ')}${crit ? ' (powertrain/overheat family)' : ''}.` })
  } else if (!milOn) {
    reasons.push({ tone: 'good', text: 'No trouble codes — MIL off.' })
  }

  // --- fuel trims: the headline engine-health read (and the oil-consumption tie-in).
  // Grade on LONG-term trim (the stable, learned correction). Short-term swings moment to
  // moment, so a skewed drive-average is a secondary "watch" note, never the main number. ---
  const banks = [
    { n: 1, ltft: snapValue(snapshots, LTFT_RE[0]), stft: snapValue(snapshots, STFT_RE[0]) },
    { n: 2, ltft: snapValue(snapshots, LTFT_RE[1]), stft: snapValue(snapshots, STFT_RE[1]) },
  ].filter((b): b is { n: number; ltft: number; stft: number | null } => b.ltft != null)

  if (!banks.length) {
    reasons.push({ tone: 'info', text: 'No fuel-trim data in this log — enable LTFT/STFT both banks for the best read.' })
  } else {
    const worst = banks.reduce((m, b) => (Math.abs(b.ltft) > Math.abs(m.ltft) ? b : m))
    const a = Math.abs(worst.ltft)
    if (a <= 6) reasons.push({ tone: 'good', text: `Long-term fuel trims tight (worst bank ${pct(worst.ltft)}) — the ECU isn't fighting the engine.` })
    else if (a <= 10) { score -= 6; reasons.push({ tone: 'watch', text: `LTFT ${pct(worst.ltft)} (bank ${worst.n}) — mild drift; watch the trend log-to-log.` }) }
    else if (a <= 18) { score -= 18; reasons.push({ tone: 'bad', text: `LTFT ${pct(worst.ltft)} (bank ${worst.n}) — ${worst.ltft > 0 ? 'lean (vacuum leak / weak fuel delivery)' : 'rich (leaking injector / MAF)'} territory.` }) }
    else { score -= 30; reasons.push({ tone: 'bad', text: `LTFT ${pct(worst.ltft)} (bank ${worst.n}) — large correction; diagnose.` }) }

    // single-bank asymmetry (a one-sided cause: O2 / injector / intake leak)
    if (banks.length === 2 && Math.abs(banks[0].ltft - banks[1].ltft) > 5) {
      score -= 4
      reasons.push({ tone: 'watch', text: `Banks differ by ${pct(banks[0].ltft - banks[1].ltft)} (B1 ${pct(banks[0].ltft)} vs B2 ${pct(banks[1].ltft)}) — points to a single-bank cause.` })
    }

    // short-term overlay: only flag if the drive-average STFT meaningfully adds to LTFT
    const cw = banks.reduce((m, b) => (Math.abs(b.ltft + (b.stft ?? 0)) > Math.abs(m.ltft + (m.stft ?? 0)) ? b : m))
    const combined = cw.ltft + (cw.stft ?? 0)
    if (cw.stft != null && Math.abs(combined) > 10 && Math.abs(combined) > Math.abs(cw.ltft) + 3) {
      score -= 3
      reasons.push({ tone: 'watch', text: `Short-term trim averaged ${pct(cw.stft)} on bank ${cw.n} — ran a bit ${combined < 0 ? 'rich' : 'lean'} this drive (often warmup/idle); confirm on a steady cruise.` })
    }
  }

  // --- coolant / warmup (normalized to °C) ---
  const coolant = coolantC(snapshots)
  if (coolant != null) {
    if (coolant > 110) { score -= 25; reasons.push({ tone: 'bad', text: `Coolant ${coolant}°C — running hot (over ~110°C).` }) }
    else if (coolant >= 85) reasons.push({ tone: 'good', text: `Reached operating temp (${coolant}°C) — thermostat OK.` })
    else if (coolant >= 60) reasons.push({ tone: 'info', text: `Coolant only ${coolant}°C — not fully warm; trims settle best after warmup.` })
    else reasons.push({ tone: 'info', text: `Coolant ${coolant}°C — cold log; warmup/thermostat not assessable.` })
  }

  // --- charging voltage (module/battery only — never an O2 'sensor voltage') ---
  const volt = snapValue(snapshots, /module voltage|battery voltage/i)
  if (volt != null) {
    if (volt >= 13.2 && volt <= 15.0) reasons.push({ tone: 'good', text: `Charging ${volt}V — alternator healthy.` })
    else if (volt > 15.0) { score -= 8; reasons.push({ tone: 'watch', text: `${volt}V — overcharging (voltage regulator).` }) }
    else if (volt >= 12.2) { score -= 6; reasons.push({ tone: 'watch', text: `${volt}V — low for a running engine; watch battery/alternator.` }) }
    else { score -= 12; reasons.push({ tone: 'bad', text: `${volt}V — weak charging.` }) }
  }

  // --- completeness note (no penalty): oil temp is the one PID worth adding ---
  if (snapValue(snapshots, /oil temp/i) == null) {
    reasons.push({ tone: 'info', text: 'No oil-temp PID — enable it in Car Scanner for a fuller picture.' })
  }

  score = Math.max(0, Math.min(100, Math.round(score)))
  return { letter: letterFor(score), score, headline: headlineFor(score), reasons }
}

function letterFor(s: number): string {
  // D spans 60–69 so it aligns with headlineFor's ≥60 band — F (<60) is the only "diagnose" grade.
  const bands: [number, string][] = [[97, 'A+'], [93, 'A'], [90, 'A−'], [87, 'B+'], [83, 'B'], [80, 'B−'], [77, 'C+'], [73, 'C'], [70, 'C−'], [60, 'D'], [0, 'F']]
  return bands.find(([n]) => s >= n)![1]
}
function headlineFor(s: number): string {
  if (s >= 90) return 'Healthy drive — nothing to act on.'
  if (s >= 80) return 'Solid — one thing to keep an eye on.'
  if (s >= 70) return 'A couple of items worth watching.'
  if (s >= 60) return 'Some attention needed.'
  return 'Diagnose before any hard driving.'
}

// Band colour for the letter chip (maps to the app's CSS vars).
export function gradeColor(letter: string): string {
  const g = letter[0]
  return g === 'A' ? 'var(--ok)' : g === 'B' ? 'var(--upcoming)' : g === 'C' ? 'var(--pending)' : 'var(--critical)'
}
export const TONE_COLOR: Record<GradeTone, string> = {
  good: 'var(--ok)', watch: 'var(--pending)', bad: 'var(--critical)', info: 'var(--muted)',
}
