/**
 * Parse an OBD log exported from an iOS app (Car Scanner / OBD Fusion / Torque CSV, or a
 * clean JSON) into a structured snapshot we can write to the DB. Best-effort + tolerant;
 * reports which columns it matched so the mapping can be tuned against a real export.
 */
import { buildTrip, type Trip } from '../trip'

export interface ParsedSample { name: string; value: number; unit?: string }
export interface ParsedLog {
  vin?: string
  mil?: boolean
  dtcs: string[]
  samples: ParsedSample[]
  sampledAt?: string
  rows: number
  source: string
  matched: string[]
  unmatchedHeaders?: string[]
  trip?: Trip
  odometer?: number // the car's actual odometer, if the log reports the PID
}

// Channel matchers for the trip chart (avoid "Engine RPM x1000" and "Speed (GPS)").
const CH_SPEED = /vehicle speed/i
const CH_RPM = /engine rpm(?! x)/i
const CH_COOLANT = /coolant/i
const CH_DIST = /distance travel/i
const CH_MPG = /^average fuel consumption( \(mpg\))?$/i // the trip average, not the Today/Week/total variants
const CH_FUELUSED = /^fuel used( \(gallon\))?$/i
const CH_ODO = /vehicle odometer|^odometer/i

// Canonical PIDs we care about + fuzzy header matchers. Fuel trims are the oil-consumption signal.
const PIDS: { key: string; name: string; unit: string; re: RegExp; agg: 'last' | 'mean' }[] = [
  { key: 'coolant', name: 'Coolant temp', unit: '°C', re: /coolant.*temp|engine coolant/i, agg: 'last' },
  { key: 'oil', name: 'Engine oil temp', unit: '°C', re: /oil temp/i, agg: 'last' },
  { key: 'iat', name: 'Intake air temp', unit: '°C', re: /intake air temp|\biat\b/i, agg: 'last' },
  { key: 'rpm', name: 'Engine RPM', unit: 'rpm', re: /engine rpm|\brpm\b|engine speed/i, agg: 'mean' },
  { key: 'load', name: 'Engine load', unit: '%', re: /engine load|calculated load/i, agg: 'mean' },
  { key: 'throttle', name: 'Throttle', unit: '%', re: /throttle/i, agg: 'mean' },
  { key: 'map', name: 'Intake MAP', unit: 'kPa', re: /manifold.*pressure|intake.*map\b/i, agg: 'mean' },
  { key: 'maf', name: 'MAF', unit: 'g/s', re: /\bmaf\b|mass air/i, agg: 'mean' },
  { key: 'stft1', name: 'Short term fuel trim bank 1', unit: '%', re: /short.*fuel.*trim.*(bank\s*)?1|stft.*1/i, agg: 'mean' },
  { key: 'ltft1', name: 'Long term fuel trim bank 1', unit: '%', re: /long.*fuel.*trim.*(bank\s*)?1|ltft.*1/i, agg: 'mean' },
  { key: 'stft2', name: 'Short term fuel trim bank 2', unit: '%', re: /short.*fuel.*trim.*(bank\s*)?2|stft.*2/i, agg: 'mean' },
  { key: 'ltft2', name: 'Long term fuel trim bank 2', unit: '%', re: /long.*fuel.*trim.*(bank\s*)?2|ltft.*2/i, agg: 'mean' },
  { key: 'speed', name: 'Vehicle speed', unit: 'km/h', re: /vehicle speed|^speed(?!.*gps)/i, agg: 'mean' },
  { key: 'fuel', name: 'Fuel level', unit: '%', re: /fuel level/i, agg: 'last' },
  { key: 'volt', name: 'Module voltage', unit: 'V', re: /module voltage|battery voltage|^voltage/i, agg: 'last' },
  // drive-cycle / emissions-readiness counters (reset when DTCs are cleared)
  { key: 'warmups', name: 'Warm-ups since codes cleared', unit: '', re: /warm.?ups? since/i, agg: 'last' },
  { key: 'distclear', name: 'Distance since codes cleared', unit: 'mi', re: /distance.*since.*clear/i, agg: 'last' },
  // enhanced PIDs (Chrysler) — captured if Car Scanner logs them; absent on the generic profile
  { key: 'soc', name: 'Battery state of charge', unit: '%', re: /state of charge|battery soc|\bsoc\b/i, agg: 'last' },
  { key: 'tpms_fl', name: 'Tire pressure FL', unit: 'psi', re: /(tire|tpms).*front.*left|front.*left.*press/i, agg: 'last' },
  { key: 'tpms_fr', name: 'Tire pressure FR', unit: 'psi', re: /(tire|tpms).*front.*right|front.*right.*press/i, agg: 'last' },
  { key: 'tpms_rl', name: 'Tire pressure RL', unit: 'psi', re: /(tire|tpms).*rear.*left|rear.*left.*press/i, agg: 'last' },
  { key: 'tpms_rr', name: 'Tire pressure RR', unit: 'psi', re: /(tire|tpms).*rear.*right|rear.*right.*press/i, agg: 'last' },
]

const DTC_RE = /\b[PCBU][0-3][0-9A-F]{3}\b/g
const VIN_RE = /\b[A-HJ-NPR-Z0-9]{17}\b/g

export function parseObdLog(text: string, source = 'upload'): ParsedLog {
  const t = text.trim()
  if (t.startsWith('{') || t.startsWith('[')) return fromJson(t, source)
  return fromCsv(t, source)
}

function fromJson(t: string, source: string): ParsedLog {
  const j = JSON.parse(t)
  const o = Array.isArray(j) ? { samples: j } : j
  const samples: ParsedSample[] = (o.samples || o.pids || []).map((s: any) => ({ name: s.name || s.pid, value: Number(s.value), unit: s.unit }))
    .filter((s: ParsedSample) => s.name && Number.isFinite(s.value))
  return {
    vin: o.vin, mil: o.mil ?? o.milOn, dtcs: dedupe((o.dtcs || []).map(String)),
    samples, sampledAt: o.sampledAt || o.time, rows: 1, source, matched: samples.map((s) => s.name),
  }
}

function fromCsv(t: string, source: string): ParsedLog {
  const lines = t.split(/\r?\n/).filter((l) => l.trim().length)
  const header = lines[0]
  const delim = (header.match(/;/g)?.length ?? 0) > (header.match(/,/g)?.length ?? 0) ? ';' : header.includes('\t') ? '\t' : ','
  const cell = (s: string) => s.trim().replace(/^"|"$/g, '')
  const rows = lines.map((l) => l.split(delim).map(cell))
  const head = rows[0]
  const body = rows.slice(1)

  // Decimal style from the DATA, not the delimiter: Car Scanner's ;-delimited "long" export
  // still uses dot decimals; only true EU exports use decimal commas. (The old `;`⇒comma
  // assumption silently mangled every value in a long export.)
  const sample = body.slice(0, 300).flatMap((r) => r).join(' ')
  const decimalComma = (sample.match(/\d,\d/g)?.length ?? 0) > (sample.match(/\d\.\d/g)?.length ?? 0)
  const toNum = (s: string): number | null => {
    if (!s) return null
    let c = s.replace(/[^\d.,\-]/g, '')
    if (decimalComma) c = c.replace(/\./g, '').replace(',', '.')
    else c = c.replace(/,/g, '')
    const n = parseFloat(c)
    return Number.isFinite(n) ? n : null
  }

  // DTCs + VIN from the raw text anywhere; real timestamp from the export filename.
  const dtcs = dedupe((t.toUpperCase().match(DTC_RE) || []))
  const vin = (t.toUpperCase().match(VIN_RE) || []).find((v) => !/^[0-9]+$/.test(v))
  const fromName = timeFromName(source)

  // Column helpers — used by trip extraction (GPS path + duration live in columns in both formats).
  const colIdx = (re: RegExp) => head.findIndex((h) => re.test(h))
  const colSeries = (re: RegExp): number[] => {
    const c = colIdx(re); if (c < 0) return []
    const out: number[] = []
    for (const r of body) { const n = toNum(r[c] ?? ''); if (n != null) out.push(n) }
    return out
  }
  const collectPath = (): [number, number][] => {
    const la = colIdx(/latitude/i), lo = colIdx(/longt?itude/i)
    if (la < 0 || lo < 0) return []
    const out: [number, number][] = []
    for (const r of body) { const a = toNum(r[la] ?? ''), b = toNum(r[lo] ?? ''); if (a != null && b != null && (a !== 0 || b !== 0)) out.push([a, b]) }
    return out
  }
  const lastOf = (a: number[]) => (a.length ? a[a.length - 1] : null)

  const aggregate = (vals: number[], agg: 'last' | 'mean') =>
    Math.round((agg === 'mean' ? vals.reduce((a, b) => a + b, 0) / vals.length : vals[vals.length - 1]) * 10) / 10

  // "Long"/tall export (Car Scanner's default): one reading per row, with PID + VALUE columns.
  const pidCol = head.findIndex((h) => /^pid$/i.test(h))
  const valCol = head.findIndex((h) => /^value$/i.test(h))
  if (pidCol >= 0 && valCol >= 0) {
    const unitCol = head.findIndex((h) => /^units?$/i.test(h))
    const byPid = new Map<string, number[]>()
    const unitOf = new Map<string, string>()
    for (const r of body) {
      const name = r[pidCol]; if (!name) continue
      const n = toNum(r[valCol] ?? ''); if (n == null) continue
      ;(byPid.get(name) ?? byPid.set(name, []).get(name)!).push(n)
      if (unitCol >= 0 && r[unitCol] && !unitOf.has(name)) unitOf.set(name, r[unitCol])
    }
    const samples: ParsedSample[] = []
    const matched: string[] = []
    for (const pid of PIDS) {
      const key = [...byPid.keys()].find((k) => pid.re.test(k))
      if (!key) continue
      matched.push(key)
      samples.push({ name: pid.name, value: aggregate(byPid.get(key)!, pid.agg), unit: unitOf.get(key) || pid.unit })
    }
    const unmatchedHeaders = [...byPid.keys()].filter((k) => !matched.includes(k))

    // Trip shape: channel series come from the pivot (one VALUE column); duration from SECONDS.
    const seriesFor = (re: RegExp) => { const k = [...byPid.keys()].find((n) => re.test(n)); return k ? byPid.get(k)! : [] }
    const secCol = colIdx(/^seconds$/i)
    const secs = secCol >= 0 ? body.map((r) => toNum(r[secCol] ?? '')).filter((n): n is number => n != null) : []
    const durationSec = secs.length >= 2 ? secs[secs.length - 1] - secs[0] : null
    const trip = buildTrip({
      durationSec, distanceMi: lastOf(seriesFor(CH_DIST)), mpg: lastOf(seriesFor(CH_MPG)), fuelUsedGal: lastOf(seriesFor(CH_FUELUSED)),
      speed: seriesFor(CH_SPEED), rpm: seriesFor(CH_RPM), coolant: seriesFor(CH_COOLANT), path: collectPath(),
    })
    return { vin, mil: undefined, dtcs, samples, sampledAt: fromName, rows: body.length, source, matched, unmatchedHeaders, trip, odometer: lastOf(seriesFor(CH_ODO)) ?? undefined }
  }

  // "Wide" export: one column per PID, one row per timestamp.
  const samples: ParsedSample[] = []
  const matched: string[] = []
  const usedCols = new Set<number>()
  for (const pid of PIDS) {
    const col = head.findIndex((h, i) => !usedCols.has(i) && pid.re.test(h))
    if (col < 0) continue
    usedCols.add(col)
    matched.push(head[col])
    const vals: number[] = []
    for (const r of body) { const n = toNum(r[col] ?? ''); if (n != null) vals.push(n) }
    if (!vals.length) continue
    const unit = head[col].match(/\(([^()]*)\)\s*$/)?.[1]?.trim() || pid.unit // real unit from the header
    samples.push({ name: pid.name, value: aggregate(vals, pid.agg), unit })
  }

  // timestamp: prefer the filename, else a time-ish column's first data row
  let sampledAt = fromName
  if (!sampledAt) {
    const timeCol = head.findIndex((h) => /time|timestamp|date/i.test(h))
    if (timeCol >= 0 && body[0]?.[timeCol]) { const d = new Date(body[0][timeCol]); if (!isNaN(d.getTime())) sampledAt = d.toISOString() }
  }

  const unmatchedHeaders = head.filter((h, i) => !usedCols.has(i) && !/time|timestamp|date/i.test(h))

  // Trip shape: channel series + duration from the wide columns.
  const wTime = colIdx(/\btime\b|timestamp/i)
  const tFirst = wTime >= 0 ? timeToSec(body[0]?.[wTime]) : null
  const tLast = wTime >= 0 ? timeToSec(body[body.length - 1]?.[wTime]) : null
  const durationSec = tFirst != null && tLast != null && tLast >= tFirst ? tLast - tFirst : null
  const trip = buildTrip({
    durationSec, distanceMi: lastOf(colSeries(CH_DIST)), mpg: lastOf(colSeries(CH_MPG)), fuelUsedGal: lastOf(colSeries(CH_FUELUSED)),
    speed: colSeries(CH_SPEED), rpm: colSeries(CH_RPM), coolant: colSeries(CH_COOLANT), path: collectPath(),
  })
  return { vin, mil: undefined, dtcs, samples, sampledAt, rows: body.length, source, matched, unmatchedHeaders, trip, odometer: lastOf(colSeries(CH_ODO)) ?? undefined }
}

// "14:08:31.439" → seconds since midnight (wide-format time-of-day column).
function timeToSec(s?: string): number | null {
  const m = s?.match(/(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d+))?/)
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + (m[4] ? +`0.${m[4]}` : 0) : null
}

// Car Scanner names exports "YYYY-MM-DD HH-MM-SS.csv" — the real local wall-clock start time.
function timeFromName(source: string): string | undefined {
  const m = source.match(/(\d{4})-(\d{2})-(\d{2})[ _T](\d{2})[-:](\d{2})[-:](\d{2})/)
  if (!m) return undefined
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`)
  return isNaN(d.getTime()) ? undefined : d.toISOString()
}

function dedupe<T>(a: T[]): T[] { return [...new Set(a)] }
