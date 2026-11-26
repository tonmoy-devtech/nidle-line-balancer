// ─── Independent audit oracle ───────────────────────────────────────────────
// A SEPARATE implementation of the approved formulas, written for the Phase 1
// audit. It shares NO code with the engine (no engine imports) and uses EXACT
// rational arithmetic (BigInt fractions), so floating-point behaviour of the
// engine can be measured against mathematically exact results.
//
// Scope: valid scenarios only (the engine's validation paths are tested
// separately). Decimal inputs are given as strings so they are exact.

// ── Exact fraction arithmetic ───────────────────────────────────────────────
const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
};

export class Fraction {
  readonly num: bigint;
  readonly den: bigint;

  constructor(num: bigint, den: bigint = 1n) {
    if (den === 0n) throw new Error("Fraction: division by zero");
    const sign = den < 0n ? -1n : 1n;
    const g = gcd(num, den) || 1n;
    this.num = (sign * num) / g;
    this.den = (sign * den) / g;
  }

  /** Parses "0.35", "60", "-1.5" exactly. */
  static of(value: string | number): Fraction {
    const text = typeof value === "number" ? String(value) : value.trim();
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
    if (!match) throw new Error(`Fraction: cannot parse "${text}"`);
    const [, sign, whole, frac = ""] = match;
    const den = 10n ** BigInt(frac.length);
    const num = BigInt(`${whole}${frac}`) * (sign === "-" ? -1n : 1n);
    return new Fraction(num, den);
  }

  add(o: Fraction): Fraction { return new Fraction(this.num * o.den + o.num * this.den, this.den * o.den); }
  sub(o: Fraction): Fraction { return new Fraction(this.num * o.den - o.num * this.den, this.den * o.den); }
  mul(o: Fraction): Fraction { return new Fraction(this.num * o.num, this.den * o.den); }
  div(o: Fraction): Fraction { return new Fraction(this.num * o.den, this.den * o.num); }
  cmp(o: Fraction): number { const d = this.num * o.den - o.num * this.den; return d === 0n ? 0 : d > 0n ? 1 : -1; }
  isZero(): boolean { return this.num === 0n; }
  ceil(): bigint { const q = this.num / this.den; return this.num % this.den === 0n || this.num < 0n ? q : q + 1n; }
  toNumber(): number {
    // Correctly rounded when numerator and denominator are exact doubles
    // (always true for the audit scenarios); otherwise a 30-digit fallback.
    const limit = BigInt(Number.MAX_SAFE_INTEGER);
    const abs = this.num < 0n ? -this.num : this.num;
    if (abs <= limit && this.den <= limit) return Number(this.num) / Number(this.den);
    const scale = 10n ** 30n;
    return Number((this.num * scale) / this.den) / 1e30;
  }
  toString(): string { return this.den === 1n ? `${this.num}` : `${this.num}/${this.den}`; }
}

const F = Fraction.of;
const ZERO = F("0");
const SIXTY = F("60");
const HUNDRED = F("100");
const ONE = F("1");
const sum = (xs: readonly Fraction[]): Fraction => xs.reduce((a, b) => a.add(b), ZERO);
const max = (xs: readonly Fraction[]): Fraction => xs.reduce((a, b) => (b.cmp(a) > 0 ? b : a));
const MIN_SAMPLES = 30; // approved rule Q3 (re-declared on purpose — no engine import)

// ── Scenario description ────────────────────────────────────────────────────
export interface ScenarioOp { seq: number; name: string; mc: string; smv: string }
export interface ScenarioSupport { seq: number; minutes?: string; pcs?: string }
export interface ScenarioStation {
  no: number;
  operator: string;
  av: string;
  supMin?: string;
  assign: number[];
  assignM?: string;
  support?: ScenarioSupport[];
  supportM?: string;
}
export interface Scenario {
  name: string;
  ops: ScenarioOp[];
  stations: ScenarioStation[];
  merges: number[][];
  plannedMP: string;
  tolerancePct: string;
  efficiencyPct: string;
  target: string | null;
  nptPct: string;
  mode: "minutes" | "pcs";
  history: { operator: string; seq: number; perf: string; n: number }[];
  skills: { operator: string; mc: string; perf: string }[];
}

export interface OracleOperation {
  rate: Fraction; workload: Fraction; allocated: Fraction; effectiveContent: Fraction;
  aMan: Fraction; rMan: Fraction; gap: Fraction; predictedRate: Fraction; predictedWorkload: Fraction;
}
export interface OracleStation {
  budget: Fraction; capacity: Fraction; load: Fraction; predictedLoad: Fraction;
  effSmv: Map<string, Fraction>; // key `${role}:${seq}`
  perf: Map<string, { perf: Fraction; source: string }>;
}
export interface OracleResult {
  styleSmv: Fraction; effectiveStyleSmv: Fraction; pitch: Fraction; takt: Fraction | null; minMP: bigint | null;
  ucl: Fraction; lcl: Fraction; layoutMP: Fraction; distinctOperators: number;
  ops: Map<number, OracleOperation>; stations: Map<number, OracleStation>; mergedLoads: Map<string, Fraction>;
  bottleneck: Fraction; potential: Fraction; actual: Fraction; loss: Fraction; lossPct: Fraction; balanceEff: Fraction;
  planned: Fraction; plannedLineEff: Fraction; predictedBottleneck: Fraction; predicted: Fraction; predictedLineEff: Fraction;
  totalAMan: Fraction; totalRMan: Fraction;
}

// ── Oracle computation ──────────────────────────────────────────────────────
export function runOracle(s: Scenario): OracleResult {
  const smv = new Map(s.ops.map((o) => [o.seq, F(o.smv)]));
  const mc = new Map(s.ops.map((o) => [o.seq, o.mc.toUpperCase()]));
  const styleSmv = sum([...smv.values()]);
  const pitch = styleSmv.div(F(s.plannedMP));
  const tol = F(s.tolerancePct).div(HUNDRED);
  const eff = F(s.efficiencyPct).div(HUNDRED);
  const npt = F(s.nptPct).div(HUNDRED);
  const takt = s.target === null ? null : SIXTY.div(F(s.target));
  const minMP = s.target === null ? null : styleSmv.mul(F(s.target)).div(SIXTY.mul(eff)).ceil();

  const perfOf = (operator: string, seq: number): { perf: Fraction; source: string } => {
    const recs = s.history.filter((h) => h.operator === operator && h.seq === seq);
    const n = recs.reduce((a, r) => a + r.n, 0);
    if (n >= MIN_SAMPLES) {
      return { perf: sum(recs.map((r) => F(r.perf).mul(F(String(r.n))))).div(F(String(n))), source: "history" };
    }
    const skill = s.skills.find((k) => k.operator === operator && k.mc.toUpperCase() === mc.get(seq));
    return skill ? { perf: F(skill.perf), source: "machineSkill" } : { perf: ONE, source: "standard" };
  };

  // Section effective SMV (F2)
  const sectionEff = (seqs: number[], m: string | undefined): Fraction[] => {
    const base = seqs.map((q) => smv.get(q) as Fraction);
    if (m === undefined) return base;
    const total = sum(base);
    return base.map((b) => b.mul(F(m)).div(total));
  };

  // Allocations
  type Entry = { seq: number; no: number; alloc: Fraction; eff: Fraction; perf: Fraction };
  const entries: Entry[] = [];
  const stations = new Map<number, OracleStation>();
  for (const st of s.stations) {
    const av = F(st.av);
    const support = st.support ?? [];
    const aEff = sectionEff(st.assign, st.assignM);
    const sEff = sectionEff(support.map((x) => x.seq), st.supportM);
    const supportAlloc: Fraction[] = [];
    let budget = ZERO;
    if (s.mode === "pcs") {
      support.forEach((x, i) => { const v = F(x.pcs ?? "0").mul(sEff[i] as Fraction); supportAlloc.push(v); budget = budget.add(v); });
    } else if (st.supMin !== undefined && F(st.supMin).cmp(ZERO) > 0) {
      budget = F(st.supMin);
      const t = sum(sEff);
      sEff.forEach((e) => supportAlloc.push(budget.mul(e).div(t)));
    } else {
      support.forEach((x) => { const v = F(x.minutes ?? "0"); supportAlloc.push(v); budget = budget.add(v); });
    }
    const capacity = av.sub(budget);
    const aTotal = sum(aEff);
    const effMap = new Map<string, Fraction>();
    const perfMap = new Map<string, { perf: Fraction; source: string }>();
    st.assign.forEach((q, i) => {
      const e = aEff[i] as Fraction;
      const p = perfOf(st.operator, q);
      effMap.set(`assign:${q}`, e); perfMap.set(`assign:${q}`, p);
      entries.push({ seq: q, no: st.no, alloc: capacity.mul(e).div(aTotal), eff: e, perf: p.perf });
    });
    support.forEach((x, i) => {
      const e = sEff[i] as Fraction;
      const p = perfOf(st.operator, x.seq);
      effMap.set(`support:${x.seq}`, e); perfMap.set(`support:${x.seq}`, p);
      entries.push({ seq: x.seq, no: st.no, alloc: supportAlloc[i] as Fraction, eff: e, perf: p.perf });
    });
    stations.set(st.no, { budget, capacity, load: ZERO, predictedLoad: ZERO, effSmv: effMap, perf: perfMap });
  }

  // Per-operation flow (F11–F15, F28)
  const ops = new Map<number, OracleOperation>();
  for (const o of s.ops) {
    const mine = entries.filter((e) => e.seq === o.seq);
    const allocated = sum(mine.map((e) => e.alloc));
    const rate = sum(mine.map((e) => e.alloc.div(e.eff)));
    const predictedRate = sum(mine.map((e) => e.alloc.mul(e.perf).div(e.eff)));
    const aMan = allocated.div(SIXTY);
    const rMan = (smv.get(o.seq) as Fraction).div(pitch);
    ops.set(o.seq, {
      rate, workload: SIXTY.div(rate), allocated, effectiveContent: allocated.div(rate),
      aMan, rMan, gap: aMan.sub(rMan), predictedRate, predictedWorkload: SIXTY.div(predictedRate),
    });
  }

  // WS loads (F18)
  for (const st of s.stations) {
    const o = stations.get(st.no) as OracleStation;
    const mine = entries.filter((e) => e.no === st.no);
    const av = F(st.av);
    (o as { load: Fraction }).load = sum(mine.map((e) => e.alloc.mul((ops.get(e.seq) as OracleOperation).workload))).div(av);
    (o as { predictedLoad: Fraction }).predictedLoad =
      sum(mine.map((e) => e.alloc.mul((ops.get(e.seq) as OracleOperation).predictedWorkload))).div(av);
  }

  // Merged loads (F19) and positions (F16)
  const mergedNos = new Set(s.merges.flat());
  const mergedLoads = new Map<string, Fraction>();
  for (const group of s.merges) {
    const load = sum(group.map((no) => {
      const st = s.stations.find((x) => x.no === no) as ScenarioStation;
      return (stations.get(no) as OracleStation).load.mul(F(st.av));
    })).div(SIXTY);
    mergedLoads.set([...group].sort((a, b) => a - b).join(","), load);
  }
  let layoutMP = ZERO;
  for (const group of s.merges) layoutMP = layoutMP.add(sum(group.map((no) => F((s.stations.find((x) => x.no === no) as ScenarioStation).av))).div(SIXTY));
  for (const st of s.stations) if (!mergedNos.has(st.no)) layoutMP = layoutMP.add(F(st.av).div(SIXTY));
  const distinctOperators = new Set(s.stations.map((st) => st.operator)).size;

  // KPIs (F20–F26, F29)
  const opList = [...ops.values()];
  const bottleneck = max(opList.map((o) => o.workload));
  const predictedBottleneck = max(opList.map((o) => o.predictedWorkload));
  const effectiveStyleSmv = sum(opList.map((o) => o.effectiveContent));
  const potential = layoutMP.mul(SIXTY).div(effectiveStyleSmv);
  const actual = SIXTY.div(bottleneck);
  const loss = potential.sub(actual);
  const planned = actual.mul(eff);
  const predicted = SIXTY.div(predictedBottleneck).mul(ONE.sub(npt));
  const lineEff = (out: Fraction) => out.mul(styleSmv).div(layoutMP.mul(SIXTY)).mul(HUNDRED);

  return {
    styleSmv, effectiveStyleSmv, pitch, takt, minMP,
    ucl: pitch.mul(ONE.add(tol)), lcl: pitch.mul(ONE.sub(tol)),
    layoutMP, distinctOperators, ops, stations, mergedLoads,
    bottleneck, potential, actual, loss, lossPct: loss.div(potential).mul(HUNDRED), balanceEff: actual.div(potential).mul(HUNDRED),
    planned, plannedLineEff: lineEff(planned), predictedBottleneck, predicted, predictedLineEff: lineEff(predicted),
    totalAMan: sum(opList.map((o) => o.aMan)), totalRMan: sum(opList.map((o) => o.rMan)),
  };
}
