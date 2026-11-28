// Phase 4b — schema, JSON-faithfulness, canonical JSON, SHA-256 (A3, A4, D2–D5, E6).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHash } from "node:crypto";
import { findNonJsonValues, validateLayoutDocument } from "../../../../schemas/line-balancing/layoutDocument.schema.ts";
import { canonicalJson } from "../../storage/canonicalJson.ts";
import { sha256 } from "../../storage/sha256.ts";
import { checkStorable } from "../../layoutDocument.service.ts";
import { allDocs, allFeaturesDoc } from "../../../../utils/line-balancing/tests/phase4b/phase4bFixtures.ts";

const clone = <T>(v: T): T => structuredClone(v);

describe("Phase 4b — document schema v1", () => {
  it("accepts every AI Suggest document and the all-features document, returning the same object", () => {
    for (const doc of [...allDocs(), allFeaturesDoc()]) {
      const r = validateLayoutDocument(doc);
      assert.equal(r.ok, true, r.ok ? "" : r.issues.join("; "));
      if (r.ok) assert.equal(r.doc, doc, "validation must return the input object (key order preserved)");
    }
  });

  it("A3: factory output contains no undefined, NaN, Infinity or -0 anywhere", () => {
    for (const doc of [...allDocs(), allFeaturesDoc()]) assert.deepEqual(findNonJsonValues(doc), []);
  });

  it("A4: NaN / Infinity / -0 / undefined are refused with their path; nothing is converted", () => {
    const cases: [string, (d: ReturnType<typeof allFeaturesDoc>) => void, RegExp][] = [
      ["NaN", (d) => { d.layout.workstations[0]!.avMin = Number.NaN; }, /layout\.workstations\[0\]\.avMin: NaN/],
      ["Infinity", (d) => { d.layout.settings.plannedMP = Infinity; }, /layout\.settings\.plannedMP: Infinity/],
      ["-0", (d) => { d.layout.workstations[1]!.supMin = -0; }, /layout\.workstations\[1\]\.supMin: -0/],
      ["undefined", (d) => { (d.layout.workstations[2] as unknown as Record<string, unknown>).assignMin = undefined; }, /layout\.workstations\[2\]\.assignMin: undefined/],
    ];
    for (const [name, mutate, pattern] of cases) {
      const doc = clone(allFeaturesDoc());
      mutate(doc);
      const r = checkStorable(doc);
      assert.equal(r.ok, false, name);
      if (!r.ok) {
        assert.equal(r.error.code, "INVALID_DOCUMENT");
        assert.ok(r.error.details.some((d) => pattern.test(d)), `${name}: ${r.error.details.join(" | ")}`);
      }
    }
  });

  it("D2: wrong types are reported with paths", () => {
    const doc = clone(allFeaturesDoc()) as unknown as Record<string, any>;
    doc.layout.workstations[3].avMin = "60";
    doc.layout.workstations = doc.layout.workstations.map((w: unknown, i: number) => (i === 0 ? { ...(w as object), assignOps: {} } : w));
    const r = validateLayoutDocument(doc);
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.ok(r.issues.some((i) => i.startsWith("layout.workstations[3].avMin:")), r.issues.join("\n"));
      assert.ok(r.issues.some((i) => i.startsWith("layout.workstations[0].assignOps:")), r.issues.join("\n"));
    }
  });

  it("D3: missing required fields are reported, never defaulted", () => {
    const missing: [string, (d: Record<string, any>) => void, string][] = [
      ["workstations", (d) => { delete d.layout.workstations; }, "layout.workstations"],
      ["supportMode", (d) => { delete d.layout.settings.supportMode; }, "layout.settings.supportMode"],
      ["OpRef.seq", (d) => { delete d.layout.workstations[0].assignOps[0].seq; }, "layout.workstations[0].assignOps[0].seq"],
      ["revision", (d) => { delete d.revision; }, "revision"],
      ["changeLog", (d) => { delete d.changeLog; }, "changeLog"],
    ];
    for (const [name, mutate, path] of missing) {
      const doc = clone(allFeaturesDoc()) as unknown as Record<string, any>;
      mutate(doc);
      const before = canonicalJson(doc);
      const r = validateLayoutDocument(doc);
      assert.equal(r.ok, false, name);
      if (!r.ok) assert.ok(r.issues.some((i) => i.startsWith(`${path}:`)), `${name}: ${r.issues.join(" | ")}`);
      assert.equal(canonicalJson(doc), before, "validation must not fill anything in");
    }
  });

  it("D4: unknown fields are rejected at the top level and nested", () => {
    for (const mutate of [
      (d: Record<string, any>) => { d.extra = 1; },
      (d: Record<string, any>) => { d.layout.workstations[0].colour = "red"; },
      (d: Record<string, any>) => { d.layout.settings.newSetting = true; },
      (d: Record<string, any>) => { d.context.operators[0].shift = "A"; },
    ]) {
      const doc = clone(allFeaturesDoc()) as unknown as Record<string, any>;
      mutate(doc);
      const r = validateLayoutDocument(doc);
      assert.equal(r.ok, false);
      if (!r.ok) assert.ok(r.issues.some((i) => /Unrecognized key/.test(i)), r.issues.join(" | "));
    }
  });

  it("D5: 1e999 in a number field fails validation", () => {
    const text = JSON.stringify(allFeaturesDoc()).replace('"avMin":60', '"avMin":1e999');
    const r = validateLayoutDocument(JSON.parse(text));
    assert.equal(r.ok, false);
  });

  it("status and approval must agree", () => {
    const doc = clone(allFeaturesDoc()) as unknown as Record<string, any>;
    doc.status = "approved";
    const r = validateLayoutDocument(doc);
    assert.equal(r.ok, false);
    if (!r.ok) assert.ok(r.issues.some((i) => i.startsWith("approval:")));
  });

  it("ids must be storage-key safe", () => {
    const doc = clone(allFeaturesDoc());
    doc.versionId = "../../etc";
    assert.equal(validateLayoutDocument(doc).ok, false);
  });
});

describe("Phase 4b — canonical JSON", () => {
  it("sorts keys at every depth and keeps array order", () => {
    assert.equal(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } }), '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}');
  });
});

describe("Phase 4b — SHA-256 (E6, NIST FIPS 180-4 vectors)", () => {
  it("matches the standard test vectors", () => {
    assert.equal(sha256(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    assert.equal(sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(sha256("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
    assert.equal(
      sha256("abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu"),
      "cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1",
    );
    assert.equal(sha256("a".repeat(1_000_000)), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
  });

  it("agrees with Node's crypto on non-ASCII text and every padding boundary", () => {
    for (const len of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) {
      const text = "Ä·é漢".repeat(len).slice(0, len);
      assert.equal(sha256(text), createHash("sha256").update(text, "utf8").digest("hex"), `length ${len}`);
    }
  });
});
