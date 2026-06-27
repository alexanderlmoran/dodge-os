// Diagnostic playbooks: DTC → what it means + what to check, written for the 3.6L Pentastar.
// Seeds are confirmable, not gospel (per the project's non-negotiables) — edit as you learn.
// Browser-safe (pure data) so the UI can render a playbook the moment a code shows up.

export interface Playbook {
  code: string // exact code or family label (e.g. "P030x")
  title: string
  meaning: string
  oilRelated: boolean // ties into the oil-consumption hunt
  causes: string[]
  checks: string[] // Pentastar-specific, ordered cheapest/most-likely first
}

// Ordered: oil-consumption-relevant families first.
export const PLAYBOOKS: Playbook[] = [
  {
    code: 'P0014', title: 'Camshaft timing over-advanced (B1 exhaust)',
    meaning: 'The intake/exhaust cam is more advanced than the ECU commanded — the VVT (variable valve timing) phaser isn’t holding position.',
    oilRelated: true,
    causes: ['Low or dirty oil (VVT is oil-pressure driven)', 'Stuck oil-control valve / solenoid', 'Worn phaser', 'Wrong oil viscosity'],
    checks: ['Check oil level + condition FIRST — this is usually oil-related on the Pentastar', 'Confirm 0W-20 and a recent change', 'Inspect/clean the oil-control valve (OCV) screen', 'Watch for cold-start rattle (phaser/tensioner wear)'],
  },
  {
    code: 'P0011', title: 'Camshaft timing over-advanced (B1 intake)',
    meaning: 'Intake cam over-advanced vs command — same VVT/oil-control story as P0014, intake side.',
    oilRelated: true,
    causes: ['Low/dirty oil', 'Sticking OCV solenoid', 'Phaser wear', 'Timing-chain stretch'],
    checks: ['Oil level + quality first', 'OCV solenoid resistance + screen', 'Listen for chain rattle at cold start'],
  },
  {
    code: 'P030x', title: 'Cylinder misfire (P0300 random, P0301–P0306 per-cylinder)',
    meaning: 'One or more cylinders aren’t burning cleanly. The last digit is the cylinder (0 = random/multiple).',
    oilRelated: true,
    causes: ['Spark plugs fouled by oil consumption', 'Ignition coil', 'Injector', 'Vacuum/PCV leak', 'Low compression'],
    checks: ['Pull the named cylinder’s plug — oil-fouling points back at consumption', 'Swap coil to a different cylinder; does the misfire follow?', 'Check fuel trims + PCV for a lean misfire', 'Compression/leak-down if a single cylinder persists'],
  },
  {
    code: 'P0171', title: 'System too lean (Bank 1)',
    meaning: 'The ECU is adding fuel because it’s reading lean — long-term fuel trim climbs positive.',
    oilRelated: true,
    causes: ['Vacuum / intake leak', 'PCV system leak (Pentastar PCV is in the valve cover)', 'Dirty MAF', 'Weak fuel delivery', 'Exhaust leak before the O2'],
    checks: ['Smoke-test for vacuum leaks', 'Inspect the integrated PCV / valve-cover — known oil-consumption + lean cause here', 'Clean the MAF', 'Compare B1 vs B2 trims (P0174 = both = upstream/PCV)'],
  },
  {
    code: 'P0174', title: 'System too lean (Bank 2)',
    meaning: 'Bank 2 reading lean. Both banks lean together points upstream (PCV / intake / MAF), not a single injector.',
    oilRelated: true,
    causes: ['PCV / valve-cover leak', 'Intake manifold gasket', 'MAF', 'Fuel pressure'],
    checks: ['If P0171 is also set, focus on shared causes: PCV, intake, MAF, fuel pressure', 'Smoke test', 'Inspect valve-cover/PCV'],
  },
  {
    code: 'P0128', title: 'Coolant below thermostat regulating temp',
    meaning: 'The engine isn’t reaching operating temp in the expected time — usually a thermostat stuck open.',
    oilRelated: false,
    causes: ['Thermostat stuck open', 'Low coolant', 'Coolant temp sensor'],
    checks: ['Confirm coolant reaches ~90–100°C on a drive (the scan grade checks this)', 'Replace thermostat if it plateaus low', 'Verify the ECT sensor reading'],
  },
  {
    code: 'P0420', title: 'Catalyst efficiency below threshold (Bank 1)',
    meaning: 'The downstream O2 sensor says the catalytic converter isn’t cleaning exhaust well enough.',
    oilRelated: true,
    causes: ['Aged/fouled catalyst (oil consumption can poison it)', 'Failing downstream O2 sensor', 'Exhaust leak', 'Lingering misfire/rich condition'],
    checks: ['Rule out misfires + fuel trims first (they kill cats)', 'Compare upstream vs downstream O2 switching', 'Address oil consumption — it shortens cat life'],
  },
  {
    code: 'P0016', title: 'Crank/cam correlation (Bank 1 sensor A)',
    meaning: 'Crankshaft and camshaft positions don’t line up — timing is off or a sensor is lying.',
    oilRelated: true,
    causes: ['VVT phaser stuck (oil)', 'Timing chain stretch / jumped tooth', 'Cam or crank sensor', 'Low oil pressure to the phaser'],
    checks: ['Oil level/pressure first (phaser is oil-driven)', 'Check for chain stretch (cold-start rattle)', 'Verify cam/crank sensor signal'],
  },
  {
    code: 'P052E', title: 'PCV regulator valve performance',
    meaning: 'The positive crankcase ventilation regulator (in the valve cover on the Pentastar) isn’t metering blow-by correctly.',
    oilRelated: true,
    causes: ['Failed PCV diaphragm in the valve cover', 'Cracked PCV hose', 'Oil pulled into the intake'],
    checks: ['Inspect/replace the valve-cover PCV — your known oil-consumption job', 'Check for oil in the intake tract', 'Watch fuel trims (a torn PCV reads lean)'],
  },
  {
    code: 'P0521', title: 'Oil pressure sensor / switch performance',
    meaning: 'The oil-pressure signal is out of expected range — sensor fault or genuine low pressure.',
    oilRelated: true,
    causes: ['Oil-pressure sensor', 'Low oil level', 'Worn oil pump / pickup screen', 'Sludge'],
    checks: ['Verify ACTUAL pressure with a mechanical gauge before condemning the pump', 'Check oil level + condition', 'Confirm the sensor reading vs the gauge'],
  },
]

const FALLBACK = (code: string): Playbook => ({
  code, title: 'Unknown / generic code',
  meaning: 'No Pentastar-specific playbook seeded for this code yet. Look it up, confirm freeze-frame conditions, and add notes.',
  oilRelated: false,
  causes: ['Verify the code with a second read', 'Check freeze-frame data for the conditions it set under'],
  checks: ['Search the exact code for your engine', 'Add a playbook entry once you’ve diagnosed it'],
})

/** Best playbook for a DTC: exact match, then family (e.g. P0301 → P030x misfire), else generic. */
export function playbookFor(code: string): Playbook {
  const c = code.toUpperCase()
  const exact = PLAYBOOKS.find((p) => p.code === c)
  if (exact) return exact
  if (/^P030[0-9]$/.test(c)) return PLAYBOOKS.find((p) => p.code === 'P030x')!
  return FALLBACK(c)
}
