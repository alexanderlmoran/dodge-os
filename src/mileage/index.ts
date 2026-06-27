import type { MileageReading, Vehicle, MileageEstimate } from '../types'

const DAY = 86_400_000
const DEFAULT_DAILY = 30 // fallback mi/day until we have ≥2 readings to measure the real rate

export function daysBetween(a: string | Date, b: string | Date): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / DAY
}

/** Measured mi/day from the spread of readings; null until we have a usable span. */
export function estimateDailyMiles(readings: MileageReading[]): number | null {
  if (readings.length < 2) return null
  const sorted = [...readings].sort((a, b) => new Date(a.reading_at).getTime() - new Date(b.reading_at).getTime())
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const days = daysBetween(first.reading_at, last.reading_at)
  const miles = last.miles - first.miles
  if (days >= 1 && miles > 0) return miles / days
  return null
}

/**
 * Current odometer estimate. The Mac isn't always in the car, so between the last known
 * reading and now we project forward at the measured (or fallback) daily rate.
 */
export function currentMileage(vehicle: Vehicle, readings: MileageReading[], now: Date = new Date()): MileageEstimate {
  const sorted = [...readings].sort((a, b) => new Date(a.reading_at).getTime() - new Date(b.reading_at).getTime())
  const last = sorted[sorted.length - 1]
  const measured = estimateDailyMiles(readings)
  const rate = measured ?? vehicle.daily_miles_est ?? DEFAULT_DAILY

  if (!last) {
    const base = vehicle.odometer ?? 0
    return {
      miles: base, estimated: false, dailyRate: Math.round(rate * 10) / 10,
      asOfMiles: vehicle.odometer ?? null, asOfDate: vehicle.odometer_at ?? null, confident: false,
    }
  }
  const days = Math.max(0, daysBetween(last.reading_at, now))
  return {
    miles: Math.round(last.miles + rate * days),
    estimated: days > 0,
    dailyRate: Math.round(rate * 10) / 10,
    asOfMiles: last.miles,
    asOfDate: last.reading_at,
    confident: measured != null,
  }
}
