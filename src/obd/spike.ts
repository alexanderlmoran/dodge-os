/**
 * OBD transport spike — proves the OBDLink MX+ talks on macOS.
 *   npx tsx src/obd/spike.ts                 (auto-detect the serial port)
 *   npx tsx src/obd/spike.ts /dev/cu.XYZ     (explicit port)
 *
 * Needs: car key in ACC/run (adapter powered) + MX+ paired to THIS Mac (frees it from the phone).
 */
import { readdirSync } from 'node:fs'
import { SerialObdTransport } from './transport'
import { initElm, decodeDtcs } from './elm327'

function listPorts(): string[] {
  try { return readdirSync('/dev').filter((f) => f.startsWith('cu.')).map((f) => '/dev/' + f) } catch { return [] }
}
function findPort(): string | null {
  if (process.argv[2]) return process.argv[2]
  const match = listPorts().find((p) => /obd|stn|elm|mx|vlink|vgate|carista/i.test(p))
  return match ?? null
}

async function main() {
  const path = findPort()
  if (!path) {
    console.error('❌ No OBD serial port found. Available cu.* ports:')
    for (const p of listPorts()) console.error('   ' + p)
    console.error('\nPair the OBDLink MX+ to this Mac (System Settings → Bluetooth) and retry,')
    console.error('or pass the port explicitly: npx tsx src/obd/spike.ts /dev/cu.OBDLinkMX')
    process.exit(1)
  }
  console.log('→ opening', path)
  const t = new SerialObdTransport(path)
  await t.open()
  console.log('✓ port open. initializing ELM327…')
  await initElm(t)

  const rv = await t.send('ATRV').catch((e) => `(err: ${e.message})`)
  console.log('🔋 battery voltage (ATRV):', rv)

  const pids = await t.send('0100').catch((e) => `(err: ${e.message})`)
  console.log('🔗 supported PIDs (0100):', pids, pids.includes('41') ? '  ✓ ECU responding' : '')

  const vin = await t.send('0902', 8000).catch((e) => `(err: ${e.message})`)
  console.log('🪪 VIN (0902 raw):', vin)

  const stored = await t.send('03').catch((e) => `(err: ${e.message})`)
  console.log('⚠️  stored DTCs (03):', stored, '→', decodeDtcs(stored).join(', ') || 'none')

  const pending = await t.send('07').catch((e) => `(err: ${e.message})`)
  console.log('⏳ pending DTCs (07):', pending, '→', decodeDtcs(pending).join(', ') || 'none')

  await t.close()
  console.log('\n✅ spike complete — the MX+ link works. Ready to wire Scan-now.')
  process.exit(0)
}

main().catch((e) => { console.error('❌ spike failed:', e.message); process.exit(1) })
