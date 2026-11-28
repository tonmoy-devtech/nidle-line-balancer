// SIMULATED DATA — not NIDLE production data.
// 60 operators with today's attendance, training for TR operations, machine
// skill (performance ratio = SMV ÷ CT) and per-operation IoT history.
// Names are generated placeholders, not real people.
import type {
  MachineSkillData,
  OperationHistoryData,
  OperatorRecord,
} from "../../types/pre-production/lineBalancingData.types.ts";
import { MACHINE_CODES } from "./machineTypes.ts";
import { between, intBetween, roundTo, seededRandom } from "./seededRandom.ts";
import { STYLES } from "./styles.ts";

const OPERATOR_COUNT = 60;
const OPERATOR_SEED = 917;
const PRESENT_RATE = 0.88;
const SECONDARY_SKILL_RATE = 0.6;
const TRAINED_RATE = 0.65;
const HISTORY_RATE = 0.8;

/**
 * Primary machine of each operator, in rotation, so every machine type has
 * enough skilled operators (SNLS 22, OVL 16, FL 6, DNLS 4, ZZ 4, KAN 2, BAR 2, BTN 2, BH 2).
 */
const PRIMARY_ROTATION: string[] = [
  ...Array<string>(22).fill("SNLS"), ...Array<string>(16).fill("OVL"), ...Array<string>(6).fill("FL"),
  ...Array<string>(4).fill("DNLS"), ...Array<string>(4).fill("ZZ"), ...Array<string>(2).fill("KAN"),
  ...Array<string>(2).fill("BAR"), ...Array<string>(2).fill("BTN"), ...Array<string>(2).fill("BH"),
];

const FIRST = ["Rahima", "Karim", "Fatema", "Jamal", "Nasima", "Mokhles", "Ratna", "Sumon", "Taslima", "Abul",
  "Faruk", "Mina", "Babul", "Shahina", "Rubel", "Kulsum"];
const LAST = ["Akter", "Hossain", "Begum", "Uddin", "Khatun", "Ali", "Das", "Ahmed", "Islam", "Karim"];

/** Operation names in all simulated styles, grouped by machine type. */
const OPERATIONS_BY_MC: Map<string, string[]> = (() => {
  const map = new Map<string, Set<string>>();
  for (const style of STYLES) {
    for (const op of style.ob) {
      const set = map.get(op.mcType) ?? new Set<string>();
      set.add(op.operation);
      map.set(op.mcType, set);
    }
  }
  return new Map([...map].map(([mc, names]) => [mc, [...names].sort()]));
})();

const TR_OPERATIONS: { name: string; mcType: string }[] = (() => {
  const seen = new Map<string, string>();
  for (const style of STYLES) for (const op of style.ob) if (op.isTrainingRequired) seen.set(op.operation, op.mcType);
  return [...seen].map(([name, mcType]) => ({ name, mcType }));
})();

interface Generated {
  operators: OperatorRecord[];
  machineSkills: MachineSkillData[];
  operationHistory: OperationHistoryData[];
}

function generate(): Generated {
  const rand = seededRandom(OPERATOR_SEED);
  const operators: OperatorRecord[] = [];
  const machineSkills: MachineSkillData[] = [];
  const operationHistory: OperationHistoryData[] = [];

  for (let i = 0; i < OPERATOR_COUNT; i++) {
    const id = `OP-${String(i + 1).padStart(3, "0")}`;
    const name = `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length + i) % LAST.length]}`;
    const primary = PRIMARY_ROTATION[i] ?? "SNLS";

    // Machine skills: strong on the primary machine, sometimes on a second one,
    // and weak (below the 0.70 threshold) on a third.
    const skills = new Map<string, number>([[primary, roundTo(between(rand, 0.85, 1.15), 2)]]);
    if (rand() < SECONDARY_SKILL_RATE) {
      const secondary = MACHINE_CODES[intBetween(rand, 0, MACHINE_CODES.length - 1)] as string;
      if (!skills.has(secondary)) skills.set(secondary, roundTo(between(rand, 0.72, 0.98), 2));
    }
    const weak = MACHINE_CODES[intBetween(rand, 0, MACHINE_CODES.length - 1)] as string;
    if (!skills.has(weak)) skills.set(weak, roundTo(between(rand, 0.45, 0.68), 2));
    for (const [mcType, performance] of skills) machineSkills.push({ operatorId: id, mcType, performance });

    // Training for TR operations on machines the operator is skilled at.
    const trainedOperations = TR_OPERATIONS
      .filter((t) => (skills.get(t.mcType) ?? 0) >= 0.7 && rand() < TRAINED_RATE)
      .map((t) => t.name);

    // IoT history on operations of the operator's machines; some below 30 samples.
    for (const [mcType, skill] of skills) {
      for (const operation of OPERATIONS_BY_MC.get(mcType) ?? []) {
        if (rand() > HISTORY_RATE) continue;
        operationHistory.push({
          operatorId: id,
          operation,
          performance: roundTo(skill * between(rand, 0.9, 1.1), 3),
          sampleCount: intBetween(rand, 0, 240),
        });
      }
    }

    operators.push({ id, name, present: rand() < PRESENT_RATE, trainedOperations });
  }
  return { operators, machineSkills, operationHistory };
}

const GENERATED = generate();

export const OPERATORS: OperatorRecord[] = GENERATED.operators;
export const MACHINE_SKILLS: MachineSkillData[] = GENERATED.machineSkills;
export const OPERATION_HISTORY: OperationHistoryData[] = GENERATED.operationHistory;
