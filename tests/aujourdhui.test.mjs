import test from "node:test";
import assert from "node:assert/strict";

import { aujourdhui } from "../src/utils/aujourdhui.ts";
import { formatDateForInput } from "../src/utils/dateUtils.ts";

test("aujourdhui ignore e2e_aujourdhui hors du mode e2e", () => {
  const descripteur = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage"
  );
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => "2027-01-10",
      setItem: () => undefined,
    },
  });

  try {
    const attendu = formatDateForInput(new Date());
    const obtenu = aujourdhui();
    assert.equal(obtenu, attendu);
    assert.notEqual(obtenu, "2027-01-10");
  } finally {
    if (descripteur) {
      Object.defineProperty(globalThis, "localStorage", descripteur);
    } else {
      delete globalThis.localStorage;
    }
  }
});
