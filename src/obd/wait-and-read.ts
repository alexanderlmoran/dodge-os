/**
 * Wait for the MX+ link to actually respond (not just exist as a port), then read live data.
 * Tolerates the flaky reconnect: retries open+ATZ until the ECU answers, or times out.
 *   npx tsx src/obd/wait-and-read.ts [/dev/cu.PORT]
 */
import { readdirSync } from 'node:fs'
import { SerialObdTransport } from './transport'
import { initElm } from './elm327'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function findPort(): string | null {
  if (process.argv[2]) return process.argv[2]
  const m = readdirSync('/dev').filter((f) => f.startsWith('cu.')).find((d) => /obd|stn|elm|mx|vlink/i.test(d))
  return m ? '/dev/' + m : null
}
function bytes01(resp: string, pid: number): number[] | null {
  const tag = '41' + pid.toString(16).padStart(2, '0').toUpperCase()
  for (const raw of resp.split('\n')) {
    const ln = raw.replace(/[^0-9A-Fa-f]/g, '').toUpperCase()
    const i = ln.indexOf(tag)
    if (i >= 0) { const d = ln.slice(i + 4); const o: number[] = []; for (let k = 0; k + 2 <= d.length; k += 2) o.push(parseInt(d.slice(k, k + 2), 16)); return o }
  }
  return null
}

async function tryLink(path: string): Promise<SerialObdTransport | null> {
  const t = new SerialObdTransport(path)
  try {
    await t.open()
    const r = await t.send('ATZ', 2500)
    if (r && r.length) { return t }
  } catch { /* not live yet */ }
  await t.close().catch(() => {})
  return null
}

async function main() {
  const path = findPort()
  if (!path) { console.error('NO_PORT'); process.exit(1) }
  console.log('waiting for live link on', path, '… (reconnect the MX+ / turn the phone Bluetooth off)')

  let t: SerialObdTransport | null = null
  for (let i = 0; i < 40 && !t; i++) { t = await tryLink(path); if (!t) await sleep(3000) }
  if (!t) { console.error('TIMEOUT_NO_LINK after ~2min'); process.exit(1) }

  console.log('✓ LINK LIVE — reading…\n')
  await initElm(t)
  const read = async (pid: number, dec: (b: number[]) => number, unit: string, label: string) => {
    const r = await t!.send('01' + pid.toString(16).padStart(2, '0').toUpperCase()).catch(() => '')
    const b = bytes01(r, pid)
    console.log(`  ${label.padEnd(22)} ${b ? dec(b).toFixed(1) + ' ' + unit : 'n/a'}`)
  }
  await read(0x05, (b) => b[0] - 40, '°C', 'Coolant temp')
  await read(0x5c, (b) => b[0] - 40, '°C', 'Engine oil temp')
  await read(0x0f, (b) => b[0] - 40, '°C', 'Intake air temp')
  await read(0x0c, (b) => (256 * b[0] + b[1]) / 4, 'rpm', 'Engine RPM')
  await read(0x04, (b) => (b[0] * 100) / 255, '%', 'Engine load')
  await read(0x11, (b) => (b[0] * 100) / 255, '%', 'Throttle')
  await read(0x0b, (b) => b[0], 'kPa', 'Intake MAP')
  await read(0x06, (b) => ((b[0] - 128) * 100) / 128, '%', 'STFT bank 1')
  await read(0x07, (b) => ((b[0] - 128) * 100) / 128, '%', 'LTFT bank 1  *')
  await read(0x08, (b) => ((b[0] - 128) * 100) / 128, '%', 'STFT bank 2')
  await read(0x09, (b) => ((b[0] - 128) * 100) / 128, '%', 'LTFT bank 2  *')
  await read(0x2f, (b) => (b[0] * 100) / 255, '%', 'Fuel level')
  await read(0x42, (b) => (256 * b[0] + b[1]) / 1000, 'V', 'Module voltage')
  console.log('\n  (* long-term fuel trim = the oil-consumption signal)')
  await t.close()
  process.exit(0)
}
main().catch((e) => { console.error('failed:', e.message); process.exit(1) })
