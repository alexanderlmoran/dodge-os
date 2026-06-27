/**
 * Force the MX+ link and HOLD it: blueutil establishes the ACL link, then we open the serial
 * port in the same process with near-zero gap (macOS drops idle links in that gap) and retry
 * the ELM handshake tightly. Once held open + actively polled, the link stays up. Auto-recovers.
 *   npx tsx src/obd/force-connect.ts <addr> <port>       env: ADDR, PORT, CYCLES=n
 *   addr = your adapter's Bluetooth address (blueutil --paired), port = its /dev/cu.* tty.
 */
import { execSync } from 'node:child_process'
import { SerialObdTransport } from './transport'
import { initElm } from './elm327'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const fmt = (n: number | null, u = '') => (n == null ? 'n/a' : n.toFixed(u === 'V' ? 2 : 1) + (u ? u : ''))
const ADDR = process.argv[2] || process.env.ADDR || ''
const PORT = process.argv[3] || process.env.PORT || ''
if (!ADDR || !PORT) {
  console.error('Usage: tsx src/obd/force-connect.ts <bluetooth-addr> <serial-port>  (or set ADDR/PORT env)')
  process.exit(1)
}
const BU = '/opt/homebrew/bin/blueutil'

function bytes01(resp: string, pid: number): number[] | null {
  const tag = '41' + pid.toString(16).padStart(2, '0').toUpperCase()
  for (const raw of resp.split('\n')) {
    const ln = raw.replace(/[^0-9A-Fa-f]/g, '').toUpperCase()
    const i = ln.indexOf(tag)
    if (i >= 0) { const d = ln.slice(i + 4); const o: number[] = []; for (let k = 0; k + 2 <= d.length; k += 2) o.push(parseInt(d.slice(k, k + 2), 16)); return o }
  }
  return null
}
function forceAcl(): void { try { execSync(`${BU} --connect ${ADDR}`, { timeout: 15000, stdio: 'ignore' }) } catch { /* try anyway */ } }

async function establish(): Promise<SerialObdTransport | null> {
  for (let outer = 0; outer < 8; outer++) {
    forceAcl() // bring the ACL link up
    const t = new SerialObdTransport(PORT)
    try { await t.open() } catch { await sleep(1000); continue } // open RIGHT AWAY (no gap)
    for (let i = 0; i < 25; i++) { // tight handshake retries while the link is fresh
      try { const r = await t.send('ATZ', 1200); if (r && r.replace(/[^\x20-\x7e]/g, '').length > 0) { await initElm(t); return t } } catch { /* settling */ }
      await sleep(250)
    }
    await t.close().catch(() => {})
    await sleep(700)
    console.log(`  …establish attempt ${outer + 1} failed, re-forcing`)
  }
  return null
}

async function main() {
  console.log('forcing connection (blueutil ACL + immediate port hold)…')
  let t = await establish()
  if (!t) { console.error('COULD_NOT_ESTABLISH'); process.exit(1) }
  console.log('✓ CONNECTED & HELD — streaming (auto-recovers on drop):\n')

  const read = async (pid: number, dec: (b: number[]) => number): Promise<number | null> => {
    const r = await t!.send('01' + pid.toString(16).padStart(2, '0').toUpperCase()).catch(() => '')
    const b = bytes01(r, pid); return b ? dec(b) : null
  }
  const CYCLES = Number(process.env.CYCLES) || 20
  let fails = 0
  for (let n = 0; n < CYCLES; n++) {
    try {
      const cool = await read(0x05, (b) => b[0] - 40)
      const oil = await read(0x5c, (b) => b[0] - 40)
      const rpm = await read(0x0c, (b) => (256 * b[0] + b[1]) / 4)
      const stft1 = await read(0x06, (b) => ((b[0] - 128) * 100) / 128)
      const ltft1 = await read(0x07, (b) => ((b[0] - 128) * 100) / 128)
      const ltft2 = await read(0x09, (b) => ((b[0] - 128) * 100) / 128)
      const v = await read(0x42, (b) => (256 * b[0] + b[1]) / 1000)
      if (cool == null && rpm == null) throw new Error('no data')
      fails = 0
      console.log(`  [${n}] coolant ${fmt(cool, '°C')}  oil ${fmt(oil, '°C')}  rpm ${fmt(rpm)}  STFT1 ${fmt(stft1, '%')}  LTFT1 ${fmt(ltft1, '%')}  LTFT2 ${fmt(ltft2, '%')}  ${fmt(v, 'V')}`)
    } catch {
      if (++fails >= 2) {
        console.log('  … dropped — re-forcing link')
        await t.close().catch(() => {})
        t = await establish()
        if (!t) { console.error('LINK_LOST'); process.exit(1) }
        fails = 0
        console.log('  ✓ reconnected')
      }
    }
    await sleep(3000)
  }
  await t.close()
  console.log('\n✅ done — connection held the whole time.')
  process.exit(0)
}
main().catch((e) => { console.error('failed:', e.message); process.exit(1) })
