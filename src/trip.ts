// A drive's shape — downsampled time-series + summary stats extracted at import time, so a
// log isn't just averaged away into one number. Stored on the scan; rendered as sparklines +
// a GPS path in the scan detail. Browser-safe (pure).

export interface TripChannel {
  key: string
  label: string
  unit: string
  color: string // CSS var
  points: number[] // downsampled values
  max: number | null
}
export interface Trip {
  durationMin: number | null
  distanceMi: number | null
  maxSpeed: number | null
  maxRpm: number | null
  idlePct: number | null // % of samples with speed < 1
  mpg: number | null // this drive's average fuel economy (from the OBD)
  fuelUsedGal: number | null // gallons burned this drive
  channels: TripChannel[]
  path: [number, number][] // downsampled [lat, lng]
}

// Evenly sample an array down to ≤ n points (keeps first + last; cheap, no interpolation).
export function downsample<T>(arr: T[], n = 60): T[] {
  if (arr.length <= n) return arr.slice()
  const step = (arr.length - 1) / (n - 1)
  const out: T[] = []
  for (let i = 0; i < n; i++) out.push(arr[Math.round(i * step)])
  return out
}

const max = (a: number[]) => (a.length ? Math.max(...a) : null)

export function buildTrip(opts: {
  durationSec: number | null
  distanceMi: number | null
  mpg: number | null
  fuelUsedGal: number | null
  speed: number[]
  rpm: number[]
  coolant: number[]
  path: [number, number][]
}): Trip | undefined {
  const { speed, rpm, coolant, path } = opts
  // Need at least one real channel with a handful of points to be worth a chart.
  if (speed.length < 5 && rpm.length < 5) return undefined

  const channels: TripChannel[] = []
  const add = (key: string, label: string, unit: string, color: string, vals: number[]) => {
    if (vals.length >= 5) channels.push({ key, label, unit, color, points: downsample(vals), max: max(vals) })
  }
  add('speed', 'Speed', 'mph', 'var(--upcoming)', speed)
  add('rpm', 'RPM', 'rpm', 'var(--attention)', rpm)
  add('coolant', 'Coolant', '°C', 'var(--ok)', coolant)

  const idlePct = speed.length ? Math.round((speed.filter((v) => v < 1).length / speed.length) * 100) : null
  return {
    durationMin: opts.durationSec != null ? Math.round((opts.durationSec / 60) * 10) / 10 : null,
    distanceMi: opts.distanceMi != null ? Math.round(opts.distanceMi * 10) / 10 : null,
    maxSpeed: max(speed),
    maxRpm: max(rpm) != null ? Math.round(max(rpm)!) : null,
    idlePct,
    mpg: opts.mpg != null ? Math.round(opts.mpg * 10) / 10 : null,
    fuelUsedGal: opts.fuelUsedGal != null ? Math.round(opts.fuelUsedGal * 100) / 100 : null,
    channels,
    path: downsample(path, 120),
  }
}
