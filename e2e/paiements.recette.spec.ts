// =============================================================================
// Fichier : e2e/paiements.recette.spec.ts
// Rôle    : Test de bout en bout (Playwright) de l'écran Paiements Attanzil :
//           plan de 5 échéances, passage des mois (horloge simulée), retard,
//           encaissements, anti-doublon, plafond du reste dû, annulation avec
//           motif sans suppression, export CSV. Les attentes ne doivent PAS
//           être modifiées ; seul e2e/paiements.helpers.ts est à écrire.
// Auteur  : Saïd
// Date    : 2026-12-04
// Usage   : npx playwright test e2e/paiements.recette.spec.ts
//           Toujours contre la branche Neon e2e Attanzil, jamais la prod.
//           Les paiements ne pouvant plus être supprimés, chaque exécution
//           crée un élève de test au nom unique.
// =============================================================================

import { test, expect, type Page } from "@playwright/test";
import {
  connexionAttanzil,
  fixerDate,
  creerEleveTest,
  ouvrirPaiements,
  lireLigne,
  filtrer,
  elevesAffiches,
  ouvrirFiche,
  creerPlan,
  encaisser,
  lireErreurEncaissement,
  lireHistorique,
  annulerPlusRecent,
  exporterCsv,
} from "./paiements.helpers";

const NOM = `E2E PAIEMENT ${Date.now()}`;

test.describe.serial("Paiements Attanzil : un plan de 5 échéances sur plusieurs mois", () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await connexionAttanzil(page);
    await fixerDate(page, "2027-01-10T10:00:00+01:00");
    await creerEleveTest(page, NOM);
  });

  test.afterAll(async () => {
    await page.close();
  });

  test("1. sans plan : mis en évidence et filtrable", async () => {
    await ouvrirPaiements(page);
    const l = await lireLigne(page, NOM);
    expect(l.statut).toBe("sans_plan");
    await filtrer(page, "sans-plan");
    expect(await elevesAffiches(page)).toContain(NOM);
    await filtrer(page, "tous");
  });

  test("2. plan de 150 € en 5 fois à partir de janvier : janvier à payer, le reste à venir", async () => {
    await ouvrirFiche(page, NOM);
    await creerPlan(page, { total: 150, nb: 5, premierMois: "2027-01" });
    await ouvrirPaiements(page);
    const l = await lireLigne(page, NOM);
    expect(l.statut).toBe("a_payer");
    expect(l.reste).toBe(150);
    expect(l.pastilles).toEqual(["a_payer", "a_venir", "a_venir", "a_venir", "a_venir"]);
  });

  test("3. février sans avoir payé janvier : en retard, en tête de liste et dans le filtre", async () => {
    await fixerDate(page, "2027-02-03T10:00:00+01:00");
    await ouvrirPaiements(page);
    const l = await lireLigne(page, NOM);
    expect(l.statut).toBe("en_retard");
    expect(l.pastilles).toEqual(["en_retard", "a_payer", "a_venir", "a_venir", "a_venir"]);
    await filtrer(page, "en-retard");
    expect(await elevesAffiches(page)).toContain(NOM);
    await filtrer(page, "tous");
  });

  test("4. encaisser plus que le reste dû est impossible", async () => {
    await ouvrirFiche(page, NOM);
    await encaisser(page, 1000, { valider: false });
    expect(await lireErreurEncaissement(page)).toMatch(/reste dû/i);
  });

  test("5. encaisser 30 € deux fois : janvier puis février payés, à jour, reste 90 €", async () => {
    await ouvrirFiche(page, NOM);
    await encaisser(page, 30);
    await ouvrirFiche(page, NOM);
    await encaisser(page, 30);
    await ouvrirPaiements(page);
    const l = await lireLigne(page, NOM);
    expect(l.statut).toBe("a_jour");
    expect(l.reste).toBe(90);
    expect(l.pastilles).toEqual(["payee", "payee", "a_venir", "a_venir", "a_venir"]);
  });

  test("6. double clic sur Valider : un seul paiement enregistré", async () => {
    await ouvrirFiche(page, NOM);
    await encaisser(page, 30, { doubleClic: true });
    await ouvrirPaiements(page);
    const l = await lireLigne(page, NOM);
    expect(l.reste).toBe(60);
    await ouvrirFiche(page, NOM);
    const h = await lireHistorique(page);
    expect(h.filter((x) => x.statut === "valide")).toHaveLength(3);
  });

  test("7. annuler le dernier paiement : motif obligatoire, paiement conservé et barré, échéance de nouveau due", async () => {
    await ouvrirFiche(page, NOM);
    await annulerPlusRecent(page, "", { valider: false });
    await expect(page.getByTestId("btn-confirmer-annulation")).toBeDisabled();
    await annulerPlusRecent(page, "Erreur de saisie");
    const h = await lireHistorique(page);
    expect(h).toHaveLength(3);
    expect(h[0]).toMatchObject({ statut: "annule", montant: 30, motif: "Erreur de saisie" });
    expect(h.slice(1).every((x) => x.statut === "valide")).toBe(true);
    await ouvrirPaiements(page);
    const l = await lireLigne(page, NOM);
    expect(l.reste).toBe(90);
    expect(l.pastilles).toEqual(["payee", "payee", "a_venir", "a_venir", "a_venir"]);
  });

  test("8. mars : l'échéance de mars devient à payer", async () => {
    await fixerDate(page, "2027-03-01T09:00:00+01:00");
    await ouvrirPaiements(page);
    const l = await lireLigne(page, NOM);
    expect(l.statut).toBe("a_payer");
    expect(l.pastilles).toEqual(["payee", "payee", "a_payer", "a_venir", "a_venir"]);
  });

  test("9. export CSV : en-tête, lignes de l'élève, annulation visible avec son motif", async () => {
    await ouvrirPaiements(page);
    const csv = await exporterCsv(page, "tout");
    expect(csv.startsWith("﻿")).toBe(true);
    const lignes = csv.slice(1).trim().split(/\r?\n/);
    expect(lignes[0]).toBe("Date;Heure;Élève;Groupe;Objet;Montant (€);Mode;Statut;Encaissé par;Annulé le;Annulé par;Motif");
    const miennes = lignes.filter((x) => x.includes(NOM));
    expect(miennes).toHaveLength(3);
    expect(miennes.filter((x) => x.includes(";Valide;"))).toHaveLength(2);
    const annulee = miennes.find((x) => x.includes(";Annulé;"));
    expect(annulee).toBeDefined();
    expect(annulee).toContain(";30,00;");
    expect(annulee!.endsWith(";Erreur de saisie")).toBe(true);
  });
});
