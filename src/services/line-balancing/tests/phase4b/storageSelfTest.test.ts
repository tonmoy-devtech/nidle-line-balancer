// Phase 4b — the storage self-test (the same code the Engine check page runs on real localStorage).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryStore } from "../../storage/keyValueStore.ts";
import { runStorageSelfTest, SELF_TEST_PREFIX } from "../../storage/storageSelfTest.ts";

describe("Phase 4b — storage self-test", () => {
  it("passes every step on a store with a browser-like quota and leaves only the app's own keys", async () => {
    const store = createMemoryStore({ "nlb.theme": "dark", "nlb.layout.mine": "{\"keep\":true}" }, { quotaChars: 5_000_000 });
    const steps = await runStorageSelfTest(store);
    for (const s of steps) assert.equal(s.pass, true, `${s.name}: ${s.detail}`);
    assert.equal(steps.length, 8); // 7 Phase 4b steps + the 4d-5 v1→v2 migration step (G9)
    assert.deepEqual(store.snapshot(), { "nlb.theme": "dark", "nlb.layout.mine": "{\"keep\":true}" });
    assert.equal(store.keys().some((k) => k.startsWith(SELF_TEST_PREFIX)), false);
  });

  it("reports a failure instead of throwing when storage breaks", async () => {
    const store = createMemoryStore({}, { quotaChars: 5_000_000, unavailable: true });
    const steps = await runStorageSelfTest(store).catch((e) => [{ name: "threw", pass: false, detail: String(e) }]);
    assert.ok(steps.some((s) => !s.pass));
    assert.ok(steps.every((s) => s.name !== "threw"), "must not throw");
  });
});
