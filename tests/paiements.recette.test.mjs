// =============================================================================
// Fichier : tests/paiements.recette.test.mjs
// Rôle    : Tests de recette des règles de paiement (plans de 5 échéances
//           maximum, statuts, répartition, cotisations mensuelles, annulation
//           sans suppression, export CSV). Ils traduisent les règles validées
//           par le responsable et ne doivent PAS être modifiés.
// Auteur  : Saïd
// Date    : 2026-12-04
// Usage   : node --test tests/paiements.recette.test.mjs
// =============================================================================

import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_ECHEANCES,
  etatEcheance,
  situationPlan,
  verifierPlan,
  proposerPlan,
  verifierModificationPlan,
  repartirPaiement,
  etatMois,
  annulerPaiement,
  historique,
  exporterCsv,
  finDeMois,
} from "../src/features/paiements/regles.ts";

const plan = (montants, premierMois = "2026-10", memberId = "m1") =>
  montants.map((montant, k) => {
    const [y, m] = premierMois.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 10);
    return { id: `e${k + 1}`, memberId, numero: k + 1, montant, dateEcheance: d };
  });

let n = 0;
const paiement = (over = {}) => ({
  id: `p${++n}`,
  memberId: "m1",
  montant: 30,
  payeLe: "2026-10-10T16:00:00Z",
  par: "Saïd",
  mode: "especes",
  echeanceId: null,
  mois: null,
  statut: "valide",
  annuleLe: null,
  annulePar: null,
  motif: null,
  ...over,
});

// ---------------------------------------------------------------------------

test("P1 chaque nouveau mois ouvre son échéance ; non payée le mois passé = en retard", () => {
  const e = plan([30, 30, 30, 30, 30]); // octobre 2026 à février 2027
  const pay = [paiement({ echeanceId: "e1" })];
  const s = situationPlan(e, pay, "2026-12-04");
  assert.deepEqual(s.echeances.map((x) => x.statut), ["payee", "en_retard", "a_payer", "a_venir", "a_venir"]);
  assert.equal(s.statut, "en_retard");
  assert.equal(s.nbEnRetard, 1);
  assert.equal(s.retardCents, 3000);
  assert.equal(s.payeCents, 3000);
  assert.equal(s.resteCents, 12000, "reste dû = 150 − 30");
  assert.equal(s.prochaine.echeance.numero, 2, "la prochaine à encaisser est la plus ancienne non payée");
});

test("P2 limite du mois : à payer jusqu'au dernier jour, en retard le lendemain", () => {
  const [e] = plan([30], "2026-11");
  assert.equal(etatEcheance(e, [], "2026-10-31").statut, "a_venir");
  assert.equal(etatEcheance(e, [], "2026-11-01").statut, "a_payer");
  assert.equal(etatEcheance(e, [], "2026-11-30").statut, "a_payer");
  assert.equal(etatEcheance(e, [], "2026-12-01").statut, "en_retard");
  assert.equal(finDeMois("2028-02-10"), "2028-02-29");
});

test("P3 encaisser 60 € règle les deux échéances les plus anciennes ; jamais plus que le reste dû", () => {
  const e = plan([30, 30, 30, 30, 30]);
  const pay = [paiement({ echeanceId: "e1" })];
  assert.deepEqual(repartirPaiement(60, e, pay, "2026-12-04"), [
    { echeanceId: "e2", montant: 30 },
    { echeanceId: "e3", montant: 30 },
  ]);
  assert.deepEqual(repartirPaiement(45, e, pay, "2026-12-04"), [
    { echeanceId: "e2", montant: 30 },
    { echeanceId: "e3", montant: 15 },
  ]);
  assert.throws(() => repartirPaiement(121, e, pay, "2026-12-04"), /reste dû/);
  assert.throws(() => repartirPaiement(0, e, pay, "2026-12-04"));
});

test("P4 paiement partiel : l'échéance reste due pour la différence", () => {
  const e = plan([30], "2026-11");
  const x = etatEcheance(e[0], [paiement({ echeanceId: "e1", montant: 10 })], "2026-12-04");
  assert.equal(x.statut, "en_retard");
  assert.equal(x.partiel, true);
  assert.equal(x.resteCents, 2000);
});

test("P5 annuler ne supprime rien : le paiement reste dans l'historique, l'échéance redevient due", () => {
  const e = plan([30], "2026-12");
  const p = paiement({ echeanceId: "e1", payeLe: "2026-12-04T17:51:00Z" });
  const annule = annulerPaiement(p, "Admin", "Erreur de saisie", "2026-12-04T18:00:00Z");
  assert.equal(annule.statut, "annule");
  assert.equal(annule.annulePar, "Admin");
  assert.equal(annule.motif, "Erreur de saisie");
  assert.equal(p.statut, "valide", "l'original n'est pas modifié en place");
  assert.equal(etatEcheance(e[0], [annule], "2026-12-04").statut, "a_payer");
  assert.equal(historique([annule], "m1").length, 1, "toujours visible dans l'historique");
  assert.throws(() => annulerPaiement(annule, "Admin", "x", "2026-12-04T18:01:00Z"), /déjà annulé/);
  assert.throws(() => annulerPaiement(p, "Admin", "   ", "2026-12-04T18:01:00Z"), /motif/);
});

test("P6 un plan : 1 à 5 échéances, une par mois, montants positifs, au 1er du mois", () => {
  assert.equal(MAX_ECHEANCES, 5);
  assert.deepEqual(verifierPlan(plan([30, 30, 30, 30, 30])), []);
  assert.ok(verifierPlan(plan([25, 25, 25, 25, 25, 25])).length > 0, "6 échéances refusées");
  assert.ok(verifierPlan([]).length > 0);
  assert.ok(verifierPlan(plan([30, 0])).length > 0, "montant nul refusé");
  const memeMois = plan([30, 30]);
  memeMois[1].dateEcheance = memeMois[0].dateEcheance;
  assert.ok(verifierPlan(memeMois).length > 0, "deux échéances le même mois refusées");
  const pas1er = plan([30]);
  pas1er[0].dateEcheance = "2026-10-15";
  assert.ok(verifierPlan(pas1er).length > 0);
});

test("P7 proposition de plan : total exact au centime, mois consécutifs", () => {
  const p = proposerPlan(150, 5, "2026-12");
  assert.deepEqual(p.map((x) => x.montant), [30, 30, 30, 30, 30]);
  assert.deepEqual(p.map((x) => x.dateEcheance), ["2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01"]);
  const q = proposerPlan(100, 3, "2026-12");
  assert.deepEqual(q.map((x) => x.montant), [33.33, 33.33, 33.34]);
  assert.throws(() => proposerPlan(150, 6, "2026-12"));
});

test("P8 un plan en cours se poursuit : échéance payée ni supprimable ni modifiable", () => {
  const ancien = plan([30, 30, 30, 30, 30]);
  const pay = [paiement({ echeanceId: "e1" })];
  const sans1 = ancien.slice(1).map((e, k) => ({ ...e, numero: k + 1 }));
  assert.ok(verifierModificationPlan(ancien, sans1, pay).some((m) => /payée/.test(m)));
  const modif1 = ancien.map((e) => (e.numero === 1 ? { ...e, montant: 20 } : e));
  assert.ok(verifierModificationPlan(ancien, modif1, pay).some((m) => /payée/.test(m)));
  const etale = [ancien[0], { numero: 2, montant: 60, dateEcheance: "2026-11-01" }, { numero: 3, montant: 60, dateEcheance: "2026-12-01" }];
  assert.deepEqual(verifierModificationPlan(ancien, etale, pay), [], "les échéances non payées peuvent être regroupées");
});

test("P9 statut global de l'élève : sans plan, soldé, à jour, à payer, en retard", () => {
  assert.equal(situationPlan([], [], "2026-12-04").statut, "sans_plan");
  const e = plan([75, 75], "2026-12");
  assert.equal(situationPlan(e, [], "2026-11-20").statut, "a_jour");
  assert.equal(situationPlan(e, [], "2026-12-04").statut, "a_payer");
  assert.equal(situationPlan(e, [], "2027-01-04").statut, "en_retard");
  const tout = [paiement({ echeanceId: "e1", montant: 75 }), paiement({ echeanceId: "e2", montant: 75 })];
  assert.equal(situationPlan(e, tout, "2027-06-01").statut, "solde");
});

test("P10 centimes exacts : 0,05 + 9,62 + 20,33 soldent une échéance de 30 €", () => {
  const e = plan([30], "2026-12");
  const pay = [0.05, 9.62, 20.33].map((montant) => paiement({ echeanceId: "e1", montant }));
  const x = etatEcheance(e[0], pay, "2026-12-04");
  assert.equal(x.statut, "payee");
  assert.equal(x.resteCents, 0);
  assert.equal(situationPlan(e, pay, "2026-12-04").statut, "solde");
});

test("P11 cotisations mensuelles : payée, partielle, à payer, en retard, exclu, mois futur", () => {
  const pay = [
    paiement({ mois: "2026-10", montant: 20 }),
    paiement({ mois: "2026-11", montant: 10 }),
    paiement({ mois: "2026-09", montant: 20, statut: "annule" }),
  ];
  const t = "2026-12-04";
  assert.equal(etatMois("m1", "2026-10", 20, pay, false, t).statut, "payee");
  const nov = etatMois("m1", "2026-11", 20, pay, false, t);
  assert.equal(nov.statut, "en_retard");
  assert.equal(nov.resteCents, 1000);
  assert.equal(etatMois("m1", "2026-09", 20, pay, false, t).statut, "en_retard", "un paiement annulé ne compte pas");
  assert.equal(etatMois("m1", "2026-12", 20, pay, false, t).statut, "a_payer");
  assert.equal(etatMois("m1", "2027-01", 20, pay, false, t).statut, "a_venir");
  assert.equal(etatMois("m1", "2026-11", 20, pay, true, t).statut, "exclu");
  assert.equal(etatMois("m2", "2026-10", 20, pay, false, t).statut, "en_retard", "les paiements d'un autre élève ne comptent pas");
});

test("P12 historique : du plus récent au plus ancien, avec date, heure et auteur", () => {
  const h = historique(
    [
      paiement({ payeLe: "2026-10-10T16:00:00Z" }),
      paiement({ payeLe: "2026-12-04T17:51:00Z", par: "Admin" }),
      paiement({ memberId: "m2", payeLe: "2026-12-05T10:00:00Z" }),
    ],
    "m1"
  );
  assert.deepEqual(h.map((p) => p.payeLe), ["2026-12-04T17:51:00Z", "2026-10-10T16:00:00Z"]);
  assert.equal(h[0].par, "Admin");
});

test("P13 export CSV : lisible par Excel en français, heure de Paris, champs protégés, annulés inclus", () => {
  const csv = exporterCsv([
    { paiement: paiement({ payeLe: "2026-12-04T17:51:00Z", montant: 30, echeanceId: "e2" }), eleve: "Amine B.", groupe: "Samedi", objet: "Échéance 2/5" },
    {
      paiement: paiement({ payeLe: "2026-07-01T08:05:00Z", montant: 20.5, statut: "annule", annuleLe: "2026-07-02T09:00:00Z", annulePar: "Admin", motif: 'Doublon; "erreur"' }),
      eleve: "Sara",
      groupe: "Dimanche",
      objet: "Cotisation juillet 2026",
    },
  ]);
  assert.ok(csv.startsWith("﻿"), "BOM pour les accents dans Excel");
  const lignes = csv.slice(1).trim().split("\r\n");
  assert.equal(lignes[0], "Date;Heure;Élève;Groupe;Objet;Montant (€);Mode;Statut;Encaissé par;Annulé le;Annulé par;Motif");
  assert.equal(lignes[1], '01/07/2026;10:05;Sara;Dimanche;Cotisation juillet 2026;20,50;especes;Annulé;Saïd;02/07/2026 11:00;Admin;"Doublon; ""erreur"""');
  assert.equal(lignes[2], "04/12/2026;18:51;Amine B.;Samedi;Échéance 2/5;30,00;especes;Valide;Saïd;;;");
});
