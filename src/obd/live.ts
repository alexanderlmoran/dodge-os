/**
 * Quick live read — grabs the diagnostic-relevant PIDs while the engine is running.
 *   npx tsx src/obd/live.ts [/dev/cu.PORT]
 */
import { readdirSync } from 'node:fs'
import { SerialObdTransport } from './transport'
import { initElm } from './elm327'

function findPort(): string | null {
  if (process.argv[2]) return process.argv[2]
  const m = readdirSync('/dev').filter((f) => f.startsWith('cu.')).find((d) => /obd|stn|elm|mx|vlink/i.test(d))
  return m ? '/dev/' + m : null
}

/** Pull the data bytes for a mode-01 PID out of an ELM response (headers on). */
function bytes01(resp: string, pid: number): number[] | null {
  const tag = '41' + pid.toString(16).padStart(2, '0').toUpperCase()
  for (const raw of resp.split('\n')) {
    const ln = raw.replace(/[^0-9A-Fa-f]/g, '').toUpperCase()
    const i = ln.indexOf(tag)
    if (i >= 0) {
      const data = ln.slice(i + 4)
      const out: number[] = []
      for (let k = 0; k + 2 <= data.length; k += 2) out.push(parseInt(data.slice(k, k + 2), 16))
      return out
    }
  }
  return null
}

async function read(t: SerialObdTransport, pid: number, decode: (b: number[]) => number, unit: string, label: string) {
  const r = await t.send('01' + pid.toString(16).padStart(2, '0').toUpperCase()).catch(() => '')
  const b = bytes01(r, pid)
  console.log(`  ${label.padEnd(22)} ${b ? decode(b).toFixed(1) + ' ' + unit : 'n/a'}`)
}

async function main() {
  const path = findPort()
  if (!path) { console.error('no OBD port'); process.exit(1) }
  const t = new SerialObdTransport(path)
  await t.open()
  await initElm(t)
  console.log('— live engine data —')
  await read(t, 0x05, (b) => b[0] - 40, '°C', 'Coolant temp')
  await read(t, 0x5c, (b) => b[0] - 40, '°C', 'Engine oil temp')
  await read(t, 0x0f, (b) => b[0] - 40, '°C', 'Intake air temp')
  await read(t, 0x0c, (b) => (256 * b[0] + b[1]) / 4, 'rpm', 'Engine RPM')
  await read(t, 0x04, (b) => (b[0] * 100) / 255, '%', 'Engine load')
  await read(t, 0x11, (b) => (b[0] * 100) / 255, '%', 'Throttle')
  await read(t, 0x0b, (b) => b[0], 'kPa', 'Intake MAP')
  await read(t, 0x10, (b) => (256 * b[0] + b[1]) / 100, 'g/s', 'MAF')
  await read(t, 0x06, (b) => ((b[0] - 128) * 100) / 128, '%', 'Short fuel trim B1')
  await read(t, 0x07, (b) => ((b[0] - 128) * 100) / 128, '%', 'Long fuel trim B1  *')
  await read(t, 0x08, (b) => ((b[0] - 128) * 100) / 128, '%', 'Short fuel trim B2')
  await read(t, 0x09, (b) => ((b[0] - 128) * 100) / 128, '%', 'Long fuel trim B2  *')
  await read(t, 0x2f, (b) => (b[0] * 100) / 255, '%', 'Fuel level')
  await read(t, 0x42, (b) => (256 * b[0] + b[1]) / 1000, 'V', 'Module voltage')
  await t.close()
  process.exit(0)
}
main().catch((e) => { console.error('failed:', e.message); process.exit(1) })
