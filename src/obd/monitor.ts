/**
 * Persistent OBD monitor — opens the port ONCE and HOLDS it open (that's what keeps the
 * Bluetooth-serial link alive on macOS), inits with retries, then streams live data and
 * auto-recovers from hiccups. Proves "force connection + stay connected".
 *   npx tsx src/obd/monitor.ts [cycles] [/dev/cu.PORT]
 */
import { readdirSync } from 'node:fs'
import { SerialObdTransport } from './transport'
import { initElm } from './elm327'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const fmt = (n: number | null, u = '') => (n == null ? 'n/a' : n.toFixed(u === 'V' ? 2 : 1) + (u ? u : ''))

const CYCLES = Number(process.argv[2]) || 12
function findPort(): string | null {
  if (process.argv[3]) return process.argv[3]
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

/** Open + hold + init with retries. Does NOT close between init attempts — holding the port
 *  open is what keeps macOS from tearing down the RFCOMM link. */
async function connect(path: string): Promise<SerialObdTransport | null> {
  const t = new SerialObdTransport(path)
  try { await t.open() } catch { return null }
  await sleep(1200)
  let ok = false
  for (let i = 0; i < 12; i++) {
    try { const r = await t.send('ATZ', 3000); if (r && r.replace(/[^\x20-\x7e]/g, '').length > 0) { ok = true; break } } catch { /* settling */ }
    await sleep(1200)
  }
  if (!ok) { await t.close().catch(() => {}); return null }
  await initElm(t)
  return t
}

async function main() {
  const path = findPort()
  if (!path) { console.error('NO_PORT'); process.exit(1) }
  console.log('connecting (holding port open)…')
  let t: SerialObdTransport | null = null
  for (let i = 0; i < 6 && !t; i++) { t = await connect(path); if (!t) { console.log(`  attempt ${i + 1}: no link yet, retrying`); await sleep(2000) } }
  if (!t) { console.error('TIMEOUT_NO_LINK'); process.exit(1) }
  console.log('✓ CONNECTED — link held open, streaming:\n')

  const read = async (pid: number, dec: (b: number[]) => number): Promise<number | null> => {
    const r = await t!.send('01' + pid.toString(16).padStart(2, '0').toUpperCase()).catch(() => '')
    const b = bytes01(r, pid)
    return b ? dec(b) : null
  }
  let fails = 0
  for (let n = 0; n < CYCLES; n++) {
    try {
      const cool = await read(0x05, (b) => b[0] - 40)
      const rpm = await read(0x0c, (b) => (256 * b[0] + b[1]) / 4)
      const stft1 = await read(0x06, (b) => ((b[0] - 128) * 100) / 128)
      const ltft1 = await read(0x07, (b) => ((b[0] - 128) * 100) / 128)
      const ltft2 = await read(0x09, (b) => ((b[0] - 128) * 100) / 128)
      const v = await read(0x42, (b) => (256 * b[0] + b[1]) / 1000)
      if (cool == null && rpm == null) throw new Error('no data')
      fails = 0
      console.log(`  coolant ${fmt(cool, '°C')}  rpm ${fmt(rpm)}  STFT1 ${fmt(stft1, '%')}  LTFT1 ${fmt(ltft1, '%')}  LTFT2 ${fmt(ltft2, '%')}  ${fmt(v, 'V')}`)
    } catch {
      if (++fails >= 3) {
        console.log('  … link dropped, reconnecting')
        await t.close().catch(() => {})
        t = await connect(path)
        if (!t) { console.error('LINK LOST — could not recover'); process.exit(1) }
        fails = 0
        console.log('  ✓ reconnected')
      } else { console.log('  … hiccup, retrying') }
    }
    await sleep(3500)
  }
  await t.close()
  console.log('\n✅ stable read complete.')
  process.exit(0)
}
main().catch((e) => { console.error('failed:', e.message); process.exit(1) })
