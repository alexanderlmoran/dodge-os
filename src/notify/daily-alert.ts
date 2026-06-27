// Daily push: a once-a-day alert of anything actionable, so you never have to open the app.
// Notifies on the Mac (osascript) AND your phone via ntfy.sh (set NTFY_TOPIC in .env; install
// the free ntfy app and subscribe to that topic). Also re-checks NHTSA for new recalls.
// Run: `npm run alert` (or on a schedule via launchd — see launchd/com.dodgeos.dailyalert.plist).
import { execFileSync } from 'node:child_process'
import { ensureSeed } from '../server/seed'
import { recompute, getDashboard } from '../alerts'
import * as repo from '../server/repo'
import { fetchRecalls } from '../server/research'

function notifyMac(title: string, body: string): void {
  try { execFileSync('osascript', ['-e', `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`]) }
  catch (e) { console.warn('[alert] mac notification failed:', (e as Error).message) }
}
// ntfy.sh — free push to your phone, no account. Headers must be ASCII, so sanitize the title.
async function notifyPush(title: string, body: string): Promise<void> {
  const topic = process.env.NTFY_TOPIC
  if (!topic) return
  try {
    await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: 'POST', body,
      headers: { Title: title.replace(/[^\x20-\x7E]/g, '').trim() || 'Dodge OS', Tags: 'car' },
    })
    console.log('[alert] pushed to ntfy.sh/' + topic)
  } catch (e) { console.warn('[alert] push failed:', (e as Error).message) }
}

async function main(): Promise<void> {
  if (process.argv.includes('--test')) {
    notifyMac('Dodge OS · test', 'Daily alerts are wired up. ✅')
    await notifyPush('Dodge OS test', 'Daily alerts are wired up — phone push works.')
    console.log('[alert] sent test notification(s)')
    return
  }

  const vid = ensureSeed()

  // Re-check NHTSA for recalls added since the last run (you imported them once).
  let newRecalls: string[] = []
  const v = repo.getVehicle(vid)
  if (v?.make && v?.model && v?.year && !process.argv.includes('--no-recalls')) {
    const before = new Set(repo.listOpenFlags(vid).filter((f) => f.kind === 'recall').map((f) => f.ref_key))
    try {
      await fetchRecalls(vid, v.make, v.model, v.year)
      newRecalls = repo.listOpenFlags(vid).filter((f) => f.kind === 'recall' && !before.has(f.ref_key)).map((f) => f.title)
    } catch (e) { console.warn('[alert] recall check failed:', (e as Error).message) }
  }

  recompute(vid)
  const d = getDashboard(vid)
  if (!d) { console.error('[alert] no dashboard'); process.exit(1) }

  // Actionable-today only: maintenance due/overdue + car health. Standing recalls/repairs are
  // excluded (they don't change day to day) — but a NEWLY-found recall is worth surfacing.
  const daily = d.alerts.filter((a) => (a.source === 'schedule' || a.source === 'car') && (a.severity === 'critical' || a.severity === 'pending'))
  const lines = daily.slice(0, 5).map((a) => `• ${a.title}`)
  for (const t of newRecalls) lines.push(`• NEW recall: ${t}`)

  if (!lines.length) {
    console.log(`[alert] all clear — readiness ${d.readiness.score}/${d.readiness.band}. No notification.`)
    return
  }
  const title = `Dodge OS · ${d.vehicle.name} (${lines.length})`
  const body = lines.join('\n')
  console.log(`[alert]\n${title}\n${body}`)
  notifyMac(title, body)
  await notifyPush(title, body)
}

main().catch((e) => { console.error('[alert]', (e as Error).message); process.exit(1) })
