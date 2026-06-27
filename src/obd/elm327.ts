import type { ObdTransport } from './transport'

/** Standard ELM327 init: reset, echo/linefeeds/spaces off, auto-detect protocol. */
export async function initElm(t: ObdTransport): Promise<void> {
  await t.send('ATZ', 4000) // reset (wait for banner)
  await t.send('ATE0') // echo off
  await t.send('ATL0') // linefeeds off
  await t.send('ATS0') // spaces off
  await t.send('ATH1') // headers on (attribute multi-ECU responses)
  await t.send('ATSP0') // protocol = auto
}

/** Decode a DTC payload (mode 03/07/0A hex bytes) into codes like P0301. */
export function decodeDtcs(hex: string): string[] {
  const clean = hex.replace(/[^0-9A-Fa-f]/g, '')
  const out: string[] = []
  for (let i = 0; i + 4 <= clean.length; i += 4) {
    const a = parseInt(clean.slice(i, i + 2), 16)
    const b = parseInt(clean.slice(i + 2, i + 4), 16)
    if (a === 0 && b === 0) continue
    const letter = ['P', 'C', 'B', 'U'][(a >> 6) & 0x3]
    const d1 = (a >> 4) & 0x3
    const d2 = a & 0xf
    out.push(`${letter}${d1}${d2.toString(16).toUpperCase()}${b.toString(16).toUpperCase().padStart(2, '0')}`)
  }
  return out
}
