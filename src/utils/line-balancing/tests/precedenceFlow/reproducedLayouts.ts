// ─── Reproduced invalid AI Suggest layouts (precedence across all WS) ───────
// Captured from AI Suggest BEFORE the fix (ENGINE_VERSION 1.0.0) on the
// simulated dataset. In each, a predecessor operation also had support work on
// a workstation AFTER the first workstation of an operation that depends on it,
// yet the old check (first WS vs first WS) reported the layout as feasible.
//   Hoodie: seq 6 on WS3 + support WS18, seq 9 (dep "6") on WS6;
//           seq 12 on WS11 + support WS14, seq 13 (dep "12") on WS12/WS13.
//   T-Shirt: seq 5 on WS5 + support WS7, seq 6 (blank dep → inferred after 5) on WS6.
// Row: [wsNo, mcType, operator, avMin, supMin, assigned seqs, support seqs].

export type ReproducedRow = [no: number, mcType: string, operator: string, avMin: number, supMin: number, assign: number[], support: number[]];

export interface ReproducedLayout {
  name: string;
  styleId: string;
  lineId: string;
  plannedMP: number;
  targetOutputPerHour: number | null;
  objective: "maxOutput" | "minManpower" | "bestSkillFit";
  mergeConfigs: number[][];
  workstations: ReproducedRow[];
}

export const REPRODUCED_INVALID_LAYOUTS: ReproducedLayout[] = [
  {
    name: "Hoodie L01 MP 20 maxOutput", styleId: "STY-HOOD-03", lineId: "L01", plannedMP: 20, targetOutputPerHour: 100, objective: "maxOutput",
    mergeConfigs: [],
    workstations: [
      [1, "FL", "OP-043", 60, 0, [5], []],
      [2, "SNLS", "OP-006", 60, 0, [1], []],
      [3, "SNLS", "OP-021", 60, 0, [6], []],
      [4, "SNLS", "OP-002", 60, 0, [2], []],
      [5, "SNLS", "OP-020", 60, 0, [3], []],
      [6, "OVL", "OP-024", 60, 0, [9,8], []],
      [7, "BH", "OP-060", 60, 0, [4], []],
      [8, "OVL", "OP-038", 60, 0, [10], []],
      [9, "OVL", "OP-034", 60, 0, [10], []],
      [10, "FL", "OP-044", 60, 0, [11], []],
      [11, "OVL", "OP-033", 60, 0, [12], []],
      [12, "OVL", "OP-027", 60, 0, [13], []],
      [13, "OVL", "OP-032", 60, 0, [13], []],
      [14, "OVL", "OP-028", 60, 30.4, [7], [12]],
      [15, "OVL", "OP-029", 60, 0, [15], []],
      [16, "OVL", "OP-023", 60, 0, [14], []],
      [17, "BAR", "OP-055", 60, 0, [16,17], []],
      [18, "SNLS", "OP-017", 60, 41.5, [18], [6]],
      [19, "HELPER", "OP-001", 60, 0, [19,20], []],
    ],
  },
  {
    name: "Hoodie L01 MP 20 bestSkillFit", styleId: "STY-HOOD-03", lineId: "L01", plannedMP: 20, targetOutputPerHour: 100, objective: "bestSkillFit",
    mergeConfigs: [],
    workstations: [
      [1, "FL", "OP-043", 60, 0, [5], []],
      [2, "SNLS", "OP-006", 60, 0, [1], []],
      [3, "SNLS", "OP-021", 60, 0, [6], []],
      [4, "SNLS", "OP-002", 60, 0, [2], []],
      [5, "SNLS", "OP-020", 60, 0, [3], []],
      [6, "OVL", "OP-032", 60, 0, [9,8], []],
      [7, "BH", "OP-060", 60, 0, [4], []],
      [8, "OVL", "OP-038", 60, 0, [10], []],
      [9, "OVL", "OP-034", 60, 0, [10], []],
      [10, "FL", "OP-044", 60, 0, [11], []],
      [11, "OVL", "OP-033", 60, 0, [12], []],
      [12, "OVL", "OP-027", 60, 0, [13], []],
      [13, "OVL", "OP-024", 60, 0, [13], []],
      [14, "OVL", "OP-028", 60, 30.4, [7], [12]],
      [15, "OVL", "OP-029", 60, 0, [15], []],
      [16, "OVL", "OP-023", 60, 0, [14], []],
      [17, "BAR", "OP-055", 60, 0, [16,17], []],
      [18, "SNLS", "OP-017", 60, 41.5, [18], [6]],
      [19, "HELPER", "OP-001", 60, 0, [19,20], []],
    ],
  },
  {
    name: "T-Shirt L03 MP 15 minManpower", styleId: "STY-TEE-02", lineId: "L03", plannedMP: 15, targetOutputPerHour: null, objective: "minManpower",
    mergeConfigs: [],
    workstations: [
      [1, "SNLS", "OP-017", 60, 0, [2], []],
      [2, "OVL", "OP-032", 60, 0, [3], []],
      [3, "OVL", "OP-024", 60, 23.9, [1], [4]],
      [4, "OVL", "OP-023", 60, 0, [4], []],
      [5, "FL", "OP-040", 60, 0, [5], []],
      [6, "SNLS", "OP-018", 60, 0, [6], []],
      [7, "FL", "OP-043", 60, 11.9, [7], [5]],
      [8, "OVL", "OP-034", 60, 0, [8], []],
      [9, "OVL", "OP-029", 60, 0, [8], []],
      [10, "OVL", "OP-028", 60, 0, [9], []],
      [11, "OVL", "OP-033", 60, 0, [9], []],
      [12, "FL", "OP-044", 60, 0, [10], []],
      [13, "SNLS", "OP-020", 60, 0, [11], []],
      [14, "HELPER", "OP-001", 60, 0, [12], []],
    ],
  },
];
