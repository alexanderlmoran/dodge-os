// Interpret a car-related photo (OBD screenshot, receipt, dipstick, dashboard) with Claude
// vision and return a plain-English readout. Needs ANTHROPIC_API_KEY in .env; degrades to a
// clear message when it's missing. Uses the official SDK (Opus 4.8).
import fs from 'node:fs'
import path from 'node:path'
import Anthropic from '@anthropic-ai/sdk'

type Media = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'
const MEDIA: Record<string, Media> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' }

const PROMPT = `You are a car-diagnostics assistant for a 2021 Dodge Charger SXT (3.6L Pentastar V6).
Interpret this photo for the owner. It could be an OBD app screenshot (codes, live data, Mode-06
monitor results, readiness), a parts receipt, a dipstick, or a dashboard.

Respond in plain English, concise:
- One-line summary of what the image shows.
- The key numbers/values and whether each is normal, watch, or a problem (with the healthy range).
- For trouble codes: what they mean and what to check on this engine.
- For receipts: vendor, date, total, and the parts/service.
- End with a one-line "bottom line" for the owner.
Do not invent values you can't read. If something is unclear, say so.`

export async function analyzePhoto(photosDir: string, filename: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { ok: false, error: 'Add ANTHROPIC_API_KEY to .env to enable AI photo analysis.' }
  }
  const ext = path.extname(filename).slice(1).toLowerCase()
  const media = MEDIA[ext]
  if (!media) return { ok: false, error: `Can't analyze a .${ext} image — convert to JPEG/PNG first.` }

  let data: string
  try { data = fs.readFileSync(path.join(photosDir, filename)).toString('base64') }
  catch { return { ok: false, error: 'image file not found' } }

  try {
    const client = new Anthropic()
    const res = await client.messages.create({
      model: 'claude-opus-4-8',
      max_tokens: 1200,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: media, data } },
          { type: 'text', text: PROMPT },
        ],
      }],
    })
    const text = res.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n').trim()
    return text ? { ok: true, text } : { ok: false, error: 'no analysis returned' }
  } catch (e: any) {
    return { ok: false, error: `analysis failed: ${String(e?.message || e)}` }
  }
}
