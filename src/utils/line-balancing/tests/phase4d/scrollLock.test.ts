// Phase 4d-4 (F8, safeguard 6): nested-safe body scroll lock restores the previous state.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const body = { style: { overflow: "auto" } };
(globalThis as unknown as { document: unknown }).document = { body };
const { lockScroll } = await import("../../../../hooks/useScrollLock.ts");

describe("Phase 4d-4 — scroll lock", () => {
  it("locks while any overlay is open and restores the previous value only after the last one closes", () => {
    const releaseDrawer = lockScroll();
    assert.equal(body.style.overflow, "hidden");
    const releaseDialog = lockScroll(); // nested dialog over a drawer
    releaseDrawer(); // closing the outer one first must not unlock
    assert.equal(body.style.overflow, "hidden");
    releaseDialog();
    assert.equal(body.style.overflow, "auto", "previous value restored");
  });
  it("double release is harmless and never leaves the page locked", () => {
    const r = lockScroll();
    r();
    r();
    assert.equal(body.style.overflow, "auto");
    const a = lockScroll();
    const b = lockScroll();
    b();
    b();
    assert.equal(body.style.overflow, "hidden", "the remaining overlay still locks");
    a();
    assert.equal(body.style.overflow, "auto");
  });
});
