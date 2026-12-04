// =============================================================================
// Fichier : tests/paiements-donnees.test.mjs
// Rôle    : Tests unitaires de la couche données Attanzil, sans réseau.
//           Un client Supabase simulé enregistre les opérations.
// =============================================================================

import test from "node:test";
import assert from "node:assert/strict";

import {
  configurerDonnees,
  chargerEcheances,
  chargerPaiements,
  encaisser,
  annuler,
  enregistrerPlan,
  detecterSchemaPaiements,
  reinitialiserSchemaPaiements,
} from "../src/features/paiements/donnees.ts";

const clone = (value) => JSON.parse(JSON.stringify(value));

class FakeQuery {
  constructor(client, table) {
    this.client = client;
    this.table = table;
    this.operation = "select";
    this.filters = [];
    this.inFilter = null;
    this.payload = null;
  }

  select(columns = "") {
    this.operation = "select";
    this.columns = columns;
    return this;
  }

  order() {
    return this;
  }

  limit() {
    return this;
  }

  eq(column, value) {
    this.filters.push([column, value]);
    return this;
  }

  in(column, values) {
    this.inFilter = [column, values];
    return this;
  }

  insert(rows) {
    this.operation = "insert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  update(values) {
    this.operation = "update";
    this.payload = values;
    return this;
  }

  upsert(rows, options) {
    this.operation = "upsert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    this.options = options;
    return this;
  }

  delete() {
    this.operation = "delete";
    return this;
  }

  then(resolve, reject) {
    try {
      resolve(this.client.execute(this));
    } catch (error) {
      reject(error);
    }
  }
}

class FakeClient {
  constructor(state = {}) {
    this.schemaOld = Boolean(state.schemaOld);
    this.state = {
      payment_plan: [],
      payments: [],
      payment_exclusions: [],
      user_roles: [],
      neon_auth_user: [],
      ...state,
    };
    this.calls = { insert: [], update: [], delete: [], upsert: [] };
    this.auth = {
      getUser: async () => ({
        data: {
          user: {
            id: "user-1",
            email: "admin@attanzil.org",
            user_metadata: { name: "Admin" },
          },
        },
      }),
    };
  }

  from(table) {
    return new FakeQuery(this, table);
  }

  schema(name) {
    return {
      from: (table) =>
        new FakeQuery(
          this,
          name === "neon_auth" && table === "user"
            ? "neon_auth_user"
            : table
        ),
    };
  }

  execute(query) {
    const rows = this.state[query.table] ?? (this.state[query.table] = []);
    const match = (row) =>
      query.filters.every(([column, value]) => row[column] === value);

    if (query.operation === "select") {
      if (
        this.schemaOld &&
        query.table === "payments" &&
        String(query.columns ?? "").includes("echeance_id")
      ) {
        return {
          data: null,
          error: {
            code: "42703",
            message: "column payments.echeance_id does not exist",
          },
        };
      }
      return { data: clone(rows.filter(match)), error: null };
    }

    if (query.operation === "insert") {
      this.calls.insert.push(clone(query.payload));
      rows.push(...clone(query.payload));
      return { data: null, error: null };
    }

    if (query.operation === "update") {
      const updated = [];
      for (const row of rows) {
        if (!match(row)) continue;
        Object.assign(row, clone(query.payload));
        updated.push(clone(row));
      }
      this.calls.update.push({ payload: clone(query.payload), rows: updated });
      return { data: null, error: null };
    }

    if (query.operation === "upsert") {
      this.calls.upsert.push({ rows: clone(query.payload), options: query.options });
      for (const row of clone(query.payload)) {
        const existing = rows.find(
          (current) =>
            current.member_id === row.member_id &&
            current.number === row.number
        );
        if (existing) Object.assign(existing, row);
        else rows.push(row);
      }
      const keys = rows.map((row) => `${row.member_id}:${row.number}`);
      if (new Set(keys).size !== keys.length) {
        throw new Error("violation unique(member_id, number)");
      }
      return { data: null, error: null };
    }

    if (query.operation === "delete") {
      const [column, values] = query.inFilter ?? ["id", []];
      const removed = rows.filter((row) => values.includes(row[column]));
      this.calls.delete.push(clone(removed));
      const rest = rows.filter((row) => !values.includes(row[column]));
      this.state[query.table] = rest;
      return { data: null, error: null };
    }

    throw new Error(`Opération inconnue: ${query.operation}`);
  }
}

const configurer = (client, overrides = {}) => {
  reinitialiserSchemaPaiements();
  const notifications = [];
  configurerDonnees({
    client,
    estAttanzil: () => true,
    aujourdhui: () => "2026-12-04",
    notifier: (message) => notifications.push(message),
    ...overrides,
  });
  return notifications;
};

const paiementDb = (over = {}) => ({
  id: "p1",
  member_id: "m1",
  amount: "30.00",
  paye_le: "2026-12-04T10:00:00Z",
  echeance_id: "e1",
  mois: null,
  statut: "valide",
  annule_le: null,
  annule_par: null,
  motif_annulation: null,
  payment_mode: "mensuel",
  created_by: null,
  ...over,
});

const echeanceDb = (over = {}) => ({
  id: "e1",
  member_id: "m1",
  number: 1,
  amount: "30.00",
  due_date: "2026-12-01",
  ...over,
});

const paiementRegle = (over = {}) => ({
  id: "p1",
  memberId: "m1",
  montant: 30,
  payeLe: "2026-12-04T10:00:00Z",
  par: null,
  mode: "mensuel",
  echeanceId: "e1",
  mois: null,
  statut: "valide",
  annuleLe: null,
  annulePar: null,
  motif: null,
  ...over,
});

test("conversion base -> Paiement / Echeance", async () => {
  const client = new FakeClient({
    payments: [paiementDb({ amount: "30.00", created_by: null })],
    payment_plan: [echeanceDb({ amount: "30.00" })],
  });
  configurer(client);

  const [paiements, echeances] = await Promise.all([
    chargerPaiements("m1"),
    chargerEcheances("m1"),
  ]);

  assert.equal(paiements[0].montant, 30);
  assert.equal(paiements[0].par, null);
  assert.equal(echeances[0].montant, 30);
  assert.equal(echeances[0].dateEcheance, "2026-12-01");
});

test("encaisser : un seul insert, autant de lignes que la répartition, ids fournis", async () => {
  const client = new FakeClient();
  configurer(client);

  await encaisser([
    {
      id: "paiement-1",
      memberId: "m1",
      montant: 30,
      echeanceId: "e1",
      mois: null,
      mode: "mensuel",
    },
    {
      id: "paiement-2",
      memberId: "m1",
      montant: 15,
      echeanceId: "e2",
      mois: null,
      mode: "mensuel",
    },
  ]);

  assert.equal(client.calls.insert.length, 1);
  assert.equal(client.calls.insert[0].length, 2);
  assert.deepEqual(
    client.calls.insert[0].map((row) => row.id),
    ["paiement-1", "paiement-2"]
  );
});

test("annuler : un update, aucun delete ; motif vide refusé avant appel", async () => {
  const client = new FakeClient();
  const notifications = configurer(client);

  await assert.rejects(() => annuler(paiementRegle(), "   "));
  assert.equal(client.calls.update.length, 0);
  assert.equal(client.calls.delete.length, 0);

  const annule = await annuler(paiementRegle(), "Erreur de saisie");
  assert.equal(client.calls.update.length, 1);
  assert.equal(client.calls.delete.length, 0);
  assert.equal(client.calls.update[0].payload.statut, "annule");
  assert.equal(client.calls.update[0].payload.motif_annulation, "Erreur de saisie");
  assert.equal(annule.statut, "annule");
  assert.ok(notifications.some((message) => /motif/i.test(message)));
});

test("enregistrerPlan : 5 -> 3 avec n°1 payée, 4/5 supprimées, 1 intacte", async () => {
  const client = new FakeClient({
    payment_plan: [
      echeanceDb({ id: "e1", number: 1, amount: "30.00", due_date: "2026-10-01" }),
      echeanceDb({ id: "e2", number: 2, amount: "30.00", due_date: "2026-11-01" }),
      echeanceDb({ id: "e3", number: 3, amount: "30.00", due_date: "2026-12-01" }),
      echeanceDb({ id: "e4", number: 4, amount: "30.00", due_date: "2027-01-01" }),
      echeanceDb({ id: "e5", number: 5, amount: "30.00", due_date: "2027-02-01" }),
    ],
    payments: [
      {
        ...paiementDb({
          id: "p1",
          echeance_id: "e1",
          amount: "30.00",
          statut: "valide",
        }),
      },
    ],
  });
  configurer(client);

  const resultat = await enregistrerPlan("m1", [
    { numero: 1, montant: 30, dateEcheance: "2026-10-01" },
    { numero: 2, montant: 30, dateEcheance: "2026-11-01" },
    { numero: 3, montant: 30, dateEcheance: "2026-12-01" },
  ]);

  assert.equal(resultat.length, 3);
  assert.equal(client.calls.upsert.length, 1);
  assert.deepEqual(
    client.calls.upsert[0].rows.map((row) => row.number),
    [2, 3],
    "l'échéance 1 payée n'est pas réécrite"
  );
  assert.deepEqual(
    client.calls.delete[0].map((row) => row.id).sort(),
    ["e4", "e5"]
  );
  const e1 = client.state.payment_plan.find((row) => row.id === "e1");
  assert.deepEqual(e1, {
    id: "e1",
    member_id: "m1",
    number: 1,
    amount: "30.00",
    due_date: "2026-10-01",
  });
  assert.deepEqual(
    client.state.payment_plan.map((row) => row.number).sort(),
    [1, 2, 3]
  );
});

test("schéma non migré : mode ancien et aucune écriture", async () => {
  const client = new FakeClient({ schemaOld: true });
  const notifications = configurer(client);

  assert.equal(await detecterSchemaPaiements(), "ancien");
  await assert.rejects(() =>
    encaisser([
      {
        id: "p-old",
        memberId: "m1",
        montant: 30,
        echeanceId: null,
        mois: null,
        mode: "especes",
      },
    ])
  );
  assert.equal(client.calls.insert.length, 0);

  await assert.rejects(() => annuler(paiementRegle(), "Motif"));
  assert.equal(client.calls.update.length, 0);

  await assert.rejects(() =>
    enregistrerPlan("m1", [
      { numero: 1, montant: 30, dateEcheance: "2026-12-01" },
    ])
  );
  assert.equal(client.calls.upsert.length, 0);
  assert.ok(notifications.some((message) => /migration/i.test(message)));
});

test("schéma migré : mode nouveau", async () => {
  const client = new FakeClient();
  configurer(client);
  assert.equal(await detecterSchemaPaiements(), "nouveau");
  assert.equal(await detecterSchemaPaiements(), "nouveau");
});
