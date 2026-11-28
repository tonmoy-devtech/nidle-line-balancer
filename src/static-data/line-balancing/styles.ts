// SIMULATED DATA — not NIDLE production data.
// Five realistic operation breakdowns (OB). Each row: seq, operation, part,
// machine type, SMV (min/pc), training required (TR), explicit dependencies.
//
// Parts follow the precedence convention used by the engine: preparation parts
// (Collar, Sleeve, Pocket …) are independent feeder chains; "Assembly" and
// "Finishing" form the main chain. `dep` lists predecessor sequence numbers
// where the joining logic is specific; blank `dep` is inferred from part + seq.
import type { OBOperation } from "../../types/pre-production/lineBalancing.types.ts";
import type { StyleRecord } from "../../types/pre-production/lineBalancingData.types.ts";

type Row = [seq: number, operation: string, part: string, mcType: string, smv: number, tr?: boolean, dep?: string];

const ob = (rows: Row[]): OBOperation[] =>
  rows.map(([seq, operation, part, mcType, smv, tr = false, dep]) => ({
    seq,
    operation,
    mcType,
    smv,
    dep: dep ?? null,
    isTrainingRequired: tr,
    part: { id: null, partName: part },
  }));

export const STYLES: StyleRecord[] = [
  {
    id: "STY-POLO-01", styleNo: "STY-POLO-01", buyer: "H&M", item: "Polo Shirt",
    ob: ob([
      [1, "Placket Fuse", "Placket", "IRON", 0.12],
      [2, "Placket Run-stitch", "Placket", "SNLS", 0.35],
      [3, "Placket Box Stitch", "Placket", "SNLS", 0.4, true],
      [4, "Collar Run-stitch", "Collar", "SNLS", 0.3],
      [5, "Collar Turn & Press", "Collar", "IRON", 0.15],
      [6, "Collar Topstitch", "Collar", "SNLS", 0.28],
      [7, "Sleeve Hem", "Sleeve", "FL", 0.22],
      [8, "Main Label Attach", "Back", "SNLS", 0.1],
      [9, "Placket Attach to Front", "Assembly", "SNLS", 0.55, false, "3"],
      [10, "Shoulder Join", "Assembly", "OVL", 0.3, false, "8,9"],
      [11, "Collar Attach", "Assembly", "SNLS", 0.6, true, "6,10"],
      [12, "Neck Tape Cover", "Assembly", "SNLS", 0.25, false, "11"],
      [13, "Sleeve Attach", "Assembly", "OVL", 0.55, false, "7,12"],
      [14, "Side Seam", "Assembly", "OVL", 0.65],
      [15, "Bottom Hem", "Assembly", "FL", 0.3],
      [16, "Button Hole", "Finishing", "BH", 0.18],
      [17, "Button Attach", "Finishing", "BTN", 0.2],
      [18, "Thread Trim", "Finishing", "HELPER", 0.2],
    ]),
  },
  {
    id: "STY-TEE-02", styleNo: "STY-TEE-02", buyer: "Zara", item: "T-Shirt",
    ob: ob([
      [1, "Neck Rib Join", "Neck Rib", "OVL", 0.15],
      [2, "Main Label Attach", "Back", "SNLS", 0.1],
      [3, "Shoulder Join", "Assembly", "OVL", 0.28, false, "2"],
      [4, "Neck Rib Attach", "Assembly", "OVL", 0.35, false, "1,3"],
      [5, "Neck Topstitch", "Assembly", "FL", 0.3, true],
      [6, "Back Neck Tape", "Assembly", "SNLS", 0.25],
      [7, "Sleeve Hem", "Sleeve", "FL", 0.2],
      [8, "Sleeve Attach", "Assembly", "OVL", 0.45, false, "6,7"],
      [9, "Side Seam", "Assembly", "OVL", 0.5],
      [10, "Bottom Hem", "Assembly", "FL", 0.3],
      [11, "Care Label Attach", "Finishing", "SNLS", 0.1],
      [12, "Thread Trim & Check", "Finishing", "HELPER", 0.22],
    ]),
  },
  {
    id: "STY-HOOD-03", styleNo: "STY-HOOD-03", buyer: "Uniqlo", item: "Hoodie",
    ob: ob([
      [1, "Hood Panel Join", "Hood", "SNLS", 0.35],
      [2, "Hood Lining Join", "Hood", "SNLS", 0.3],
      [3, "Hood Topstitch", "Hood", "SNLS", 0.28],
      [4, "Hood Eyelet", "Hood", "BH", 0.12],
      [5, "Kangaroo Pocket Hem", "Pocket", "FL", 0.25],
      [6, "Kangaroo Pocket Attach", "Front", "SNLS", 0.55, true, "5"],
      [7, "Cuff Join", "Cuff", "OVL", 0.18],
      [8, "Waistband Join", "Waistband", "OVL", 0.2],
      [9, "Shoulder Join", "Assembly", "OVL", 0.3, false, "6"],
      [10, "Hood Attach", "Assembly", "OVL", 0.6, true, "4,9"],
      [11, "Neck Cover Stitch", "Assembly", "FL", 0.32, false, "10"],
      [12, "Sleeve Attach", "Assembly", "OVL", 0.55, false, "11"],
      [13, "Side Seam", "Assembly", "OVL", 0.7, false, "12"],
      [14, "Cuff Attach", "Assembly", "OVL", 0.4, false, "7,13"],
      [15, "Waistband Attach", "Assembly", "OVL", 0.5, false, "8,13"],
      [16, "Bar Tack", "Finishing", "BAR", 0.15, false, "14,15"],
      [17, "Drawcord Insert", "Finishing", "HELPER", 0.18],
      [18, "Care Label Attach", "Finishing", "SNLS", 0.1],
      [19, "Thread Trim", "Finishing", "HELPER", 0.25],
      [20, "Final Check", "Finishing", "HELPER", 0.2],
    ]),
  },
  {
    id: "STY-TRS-04", styleNo: "STY-TRS-04", buyer: "Levi Strauss", item: "Trouser",
    ob: ob([
      [1, "Front Pocket Bag Attach", "Front Pocket", "SNLS", 0.4],
      [2, "Pocket Facing Stitch", "Front Pocket", "SNLS", 0.3],
      [3, "Pocket Topstitch", "Front Pocket", "DNLS", 0.35, true],
      [4, "Back Pocket Hem", "Back Pocket", "SNLS", 0.18],
      [5, "Back Yoke Join", "Back", "OVL", 0.3],
      [6, "Back Pocket Attach", "Back", "DNLS", 0.45, true, "4,5"],
      [7, "Fly Zipper Attach", "Fly", "ZZ", 0.5, true],
      [8, "Fly Topstitch", "Fly", "SNLS", 0.3],
      [9, "Front Rise Join", "Assembly", "OVL", 0.28, false, "3,8"],
      [10, "Back Rise Join", "Assembly", "OVL", 0.28, false, "6,9"],
      [11, "Inseam", "Assembly", "OVL", 0.55],
      [12, "Side Seam", "Assembly", "OVL", 0.6],
      [13, "Side Seam Topstitch", "Assembly", "DNLS", 0.45],
      [14, "Belt Loop Make", "Belt Loop", "KAN", 0.2],
      [15, "Waistband Attach", "Assembly", "KAN", 0.55, false, "13"],
      [16, "Belt Loop Attach", "Assembly", "BAR", 0.3, false, "14,15"],
      [17, "Bottom Hem", "Assembly", "SNLS", 0.35],
      [18, "Button Hole", "Finishing", "BH", 0.12],
      [19, "Button Attach", "Finishing", "BTN", 0.15],
      [20, "Thread Trim", "Finishing", "HELPER", 0.3],
    ]),
  },
  {
    id: "STY-JKT-05", styleNo: "STY-JKT-05", buyer: "PVH Corp", item: "Jacket",
    ob: ob([
      [1, "Front Panel Lining Join", "Front", "SNLS", 0.45],
      [2, "Chest Pocket Welt", "Front", "SNLS", 0.6, true],
      [3, "Zipper Placket Attach", "Front", "ZZ", 0.55, true],
      [4, "Back Panel Join", "Back", "SNLS", 0.35],
      [5, "Sleeve Panel Join", "Sleeve", "SNLS", 0.4],
      [6, "Sleeve Lining Join", "Sleeve", "SNLS", 0.35],
      [7, "Collar Make", "Collar", "SNLS", 0.45],
      [8, "Collar Topstitch", "Collar", "SNLS", 0.3],
      [9, "Shoulder Join", "Assembly", "OVL", 0.35, false, "3,4"],
      [10, "Collar Attach", "Assembly", "SNLS", 0.7, true, "8,9"],
      [11, "Sleeve Attach", "Assembly", "OVL", 0.65, false, "6,10"],
      [12, "Side Seam", "Assembly", "OVL", 0.7],
      [13, "Lining Attach", "Assembly", "SNLS", 0.8],
      [14, "Cuff Elastic Insert", "Assembly", "ZZ", 0.3],
      [15, "Bottom Hem", "Assembly", "SNLS", 0.4],
      [16, "Zipper Topstitch", "Assembly", "SNLS", 0.45, true],
      [17, "Inner Label Attach", "Finishing", "SNLS", 0.12],
      [18, "Snap Button Attach", "Finishing", "BTN", 0.25],
      [19, "Bar Tack", "Finishing", "BAR", 0.15],
      [20, "Iron Press", "Finishing", "IRON", 0.35],
      [21, "Thread Trim", "Finishing", "HELPER", 0.3],
      [22, "Final Check", "Finishing", "HELPER", 0.25],
    ]),
  },
];
