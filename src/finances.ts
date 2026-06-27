import type { Vehicle, Expense, Finances, KeepSignal } from './types'

const YEAR = 365 * 86_400_000
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)

// Categories that are money sunk INTO the car (vs. reusable tools / cosmetic extras).
const REPAIR_CATS = new Set(['parts', 'fluids', 'labor', 'tax'])

export function computeFinances(
  vehicle: Vehicle, expenses: Expense[],
  opts: { currentMiles?: number; earliestMileage?: number; now?: Date } = {},
): Finances {
  const now = opts.now ?? new Date()
  const totalSpend = sum(expenses.map((e) => e.amount))
  const repairSpend = sum(expenses.filter((e) => REPAIR_CATS.has(e.category)).map((e) => e.amount))
  const toolSpend = sum(expenses.filter((e) => e.category === 'tools').map((e) => e.amount))
  const spendLast12mo = sum(
    expenses.filter((e) => e.spent_at && now.getTime() - new Date(e.spent_at).getTime() <= YEAR).map((e) => e.amount),
  )

  const byMap = new Map<string, number>()
  for (const e of expenses) byMap.set(e.category, (byMap.get(e.category) ?? 0) + e.amount)
  const byCategory = [...byMap.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount)

  const marketValue = vehicle.market_value ?? null
  const loanBalance = vehicle.loan_balance ?? null
  const equity = marketValue != null ? marketValue - (loanBalance ?? 0) : null
  const repairToValueRatio = marketValue && marketValue > 0 ? repairSpend / marketValue : null

  const milesTracked = opts.currentMiles != null && opts.earliestMileage != null && opts.currentMiles > opts.earliestMileage
    ? opts.currentMiles - opts.earliestMileage : null
  const costPerMile = milesTracked && milesTracked > 0 ? round2(totalSpend / milesTracked) : null

  return {
    marketValue, loanBalance, equity,
    totalSpend: round2(totalSpend), repairSpend: round2(repairSpend), toolSpend: round2(toolSpend),
    spendLast12mo: round2(spendLast12mo), byCategory, repairToValueRatio, milesTracked, costPerMile,
    keepSignal: keepSignal(marketValue, equity, spendLast12mo, repairToValueRatio ?? 0),
  }
}

// "Should I keep putting money in?" — judged on RUN COST vs value, not on the loan (which is
// sunk). High upkeep relative to value = throwing good money after a depreciating asset.
function keepSignal(value: number | null, equity: number | null, spend12mo: number, repairRatio: number): KeepSignal {
  if (value == null || value <= 0)
    return { band: 'unknown', label: 'Add value', detail: 'enter value + loan', why: 'Enter the car’s market value and loan balance to gauge keep-vs-sell.' }
  const runRatio = spend12mo / value // last-12-month upkeep as a share of the car's worth
  const worst = Math.max(runRatio, repairRatio)
  const underwater = equity != null && equity < 0
  const pctRun = Math.round(runRatio * 100)
  if (worst > 0.5)
    return { band: 'reconsider', label: 'Reconsider', detail: `${Math.round(worst * 100)}% of value in upkeep`, why: `Upkeep/repairs are running ${Math.round(worst * 100)}% of the car’s value — you’re spending real money on a depreciating asset. Weigh further repairs against replacing it.` }
  if (runRatio > 0.25)
    return { band: 'watch', label: 'Watch spend', detail: `${pctRun}%/yr upkeep`, why: `Upkeep is ${pctRun}% of the car’s value over the last year — fine for now, but watch it before sinking more in.` }
  if (underwater)
    return { band: 'hold', label: 'Drive it out', detail: `${pctRun}%/yr · underwater`, why: `You’re underwater $${Math.round(-(equity as number)).toLocaleString()} on the loan, but the car is cheap to run (${pctRun}%/yr) — driving it to payoff beats eating the negative-equity hit. Keep big repairs in check.` }
  return { band: 'hold', label: 'Hold', detail: `${pctRun}%/yr upkeep`, why: `Cheap to run (${pctRun}% of value/yr) and you have positive equity — no numbers-based reason to sell.` }
}

const round2 = (n: number) => Math.round(n * 100) / 100
