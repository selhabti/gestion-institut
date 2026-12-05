import test from "node:test";
import assert from "node:assert/strict";

import { getGroupFee } from "../src/lib/fees.ts";

test("tarif Jeudi historique avant décembre 2026", () => {
  assert.equal(getGroupFee("Jeudi", undefined, "2026-10"), 10);
  assert.equal(getGroupFee("Jeudi", { Jeudi: 15 }, "2026-11"), 10);
});

test("tarif Jeudi personnalisé à partir de décembre 2026", () => {
  assert.equal(getGroupFee("Jeudi", { Jeudi: 15 }, "2026-12"), 15);
  assert.equal(getGroupFee("Jeudi", { Jeudi: 18 }, "2027-01"), 18);
});
