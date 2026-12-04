// =============================================================================
// Fichier : e2e/paiements.helpers.ts
// Rôle    : Implémentation des helpers du test e2e Paiements Attanzil.
// =============================================================================
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";

import { connexion } from "./helpers";

export type Statut = "sans_plan" | "solde" | "en_retard" | "a_payer" | "a_jour";
export type StatutEcheance = "a_venir" | "a_payer" | "en_retard" | "payee";
export type Filtre = "tous" | "en-retard" | "a-payer" | "sans-plan" | "soldes";

const nombre = (value: string | null): number =>
  Number((value ?? "0").replace(",", "."));

const dialogues = (p: Page) => p.locator('[role="dialog"]');

async function fermerDialogues(p: Page): Promise<void> {
  for (let i = 0; i < 4; i++) {
    if ((await dialogues(p).count()) === 0) return;
    const close = p.getByRole("button", { name: "Close" }).last();
    if (await close.isVisible().catch(() => false)) {
      await close.click();
    } else {
      await p.keyboard.press("Escape");
    }
    await p.waitForTimeout(150);
  }
}

async function allerPaiements(p: Page): Promise<void> {
  await p.getByRole("tab", { name: "Admin" }).click();
  await p.getByRole("button", { name: "Paiements", exact: true }).click();
  await p.getByTestId("ligne-eleve").first().waitFor({ timeout: 30_000 });
}

/** Connexion sur la branche e2e Attanzil, avec le garde-fou de base de test. */
export async function connexionAttanzil(p: Page): Promise<void> {
  await connexion(p);
}

/** Fixe la date métier e2e (localStorage), puis recharge la page. */
export async function fixerDate(p: Page, iso: string): Promise<void> {
  const jour = iso.slice(0, 10);
  await p.evaluate(
    (valeur) => window.localStorage.setItem("e2e_aujourdhui", valeur),
    jour
  );
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.getByRole("tab", { name: "Admin" }).waitFor({ timeout: 30_000 });
}

/** Crée un élève Attanzil sans plan, nommé `nom`. */
export async function creerEleveTest(p: Page, nom: string): Promise<void> {
  await p.goto("/attanzil/dashboard", { waitUntil: "domcontentloaded" });
  await p.getByRole("tab", { name: /l.*ves/i }).click();

  const formulaire = p
    .locator("form")
    .filter({ has: p.getByPlaceholder("Nom de famille") })
    .first();
  await formulaire.waitFor({ state: "visible", timeout: 30_000 });
  await formulaire.getByPlaceholder("Prénom", { exact: true }).fill("Test");
  await formulaire.getByPlaceholder("Nom de famille").fill(nom);
  await formulaire.getByPlaceholder("Ville de résidence").fill("Test");
  await formulaire
    .getByPlaceholder("Numéro de téléphone")
    .fill(`06${Date.now().toString().slice(-8)}`);
  await formulaire.locator('button[type="submit"]').click();

  await p
    .getByText(/ajouté avec succès/i)
    .first()
    .waitFor({ timeout: 30_000 });
}

export async function ouvrirPaiements(p: Page): Promise<void> {
  await fermerDialogues(p);
  await allerPaiements(p);
}

/** Lit ligne-eleve (data-statut, data-reste en euros) et ses pastilles. */
export async function lireLigne(
  p: Page,
  nom: string
): Promise<{ statut: Statut; reste: number; pastilles: StatutEcheance[] }> {
  const row = p
    .getByTestId("ligne-eleve")
    .filter({ hasText: nom })
    .first();
  await row.waitFor({ state: "visible", timeout: 30_000 });
  const statut = (await row.getAttribute("data-statut")) as Statut;
  const reste = nombre(await row.getAttribute("data-reste"));
  const pastilles = await row
    .locator('[data-testid="pastille-echeance"]')
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-statut") ?? "a_venir")
    );
  return { statut, reste, pastilles: pastilles as StatutEcheance[] };
}

export async function filtrer(p: Page, f: Filtre): Promise<void> {
  await p.getByTestId(`filtre-${f}`).click();
  await p.waitForTimeout(100);
}

export async function elevesAffiches(p: Page): Promise<string[]> {
  return p.getByTestId("ligne-eleve").evaluateAll((rows) =>
    rows.map((row) => {
      const complet = row.getAttribute("data-eleve") ?? row.textContent ?? "";
      const premierEspace = complet.indexOf(" ");
      return premierEspace >= 0 ? complet.slice(premierEspace + 1) : complet;
    })
  );
}

export async function ouvrirFiche(p: Page, nom: string): Promise<void> {
  await fermerDialogues(p);
  await p.getByTestId("filtre-tous").click();
  const row = p
    .getByTestId("ligne-eleve")
    .filter({ hasText: nom })
    .first();
  await row.waitFor({ state: "visible", timeout: 30_000 });
  await row.click();
  await p.locator('[role="dialog"]').last().waitFor({ state: "visible" });
}

export async function creerPlan(
  p: Page,
  o: { total: number; nb: number; premierMois: string }
): Promise<void> {
  await p.getByRole("button", { name: "Créer un plan", exact: true }).click();
  await p.getByTestId("dialogue-plan").waitFor({ state: "visible" });
  await p.locator("#plan-total").fill(String(o.total));
  await p
    .getByTestId("dialogue-plan")
    .getByRole("button", { name: String(o.nb), exact: true })
    .click({ force: true });
  await p.locator("#plan-mois").fill(o.premierMois);
  await p.getByTestId("btn-valider-plan").click();
  await p.getByTestId("dialogue-plan").waitFor({ state: "hidden" });
  await fermerDialogues(p);
}

/** Ouvre la fenêtre d'encaissement, saisit le montant, valide ou non. */
export async function encaisser(
  p: Page,
  montant: number,
  o: { valider?: boolean; doubleClic?: boolean } = {}
): Promise<void> {
  const fiche = p.locator('[role="dialog"]').last();
  await fiche.locator('[data-testid="btn-encaisser"]').first().click();
  await p.getByTestId("fenetre-encaissement").waitFor({ state: "visible" });
  await p.getByTestId("montant-encaissement").fill(String(montant));

  if (o.valider === false) return;

  const bouton = p.getByTestId("btn-valider-encaissement");
  if (o.doubleClic) {
    await bouton.dblclick();
  } else {
    await bouton.click();
  }
  await p
    .getByTestId("fenetre-encaissement")
    .waitFor({ state: "hidden", timeout: 30_000 });
}

export async function lireErreurEncaissement(p: Page): Promise<string> {
  const erreur = p.getByTestId("erreur-encaissement");
  await erreur.waitFor({ state: "visible" });
  return (await erreur.textContent()) ?? "";
}

/** Historique de la fiche ouverte, du plus récent au plus ancien. */
export async function lireHistorique(
  p: Page
): Promise<{ statut: "valide" | "annule"; montant: number; motif: string | null }[]> {
  return p.getByTestId("ligne-historique").evaluateAll((lines) =>
    lines.map((line) => {
      const motif = line.getAttribute("data-motif");
      return {
        statut: line.getAttribute("data-statut") === "annule" ? "annule" : "valide",
        montant: Number((line.getAttribute("data-montant") ?? "0").replace(",", ".")),
        motif: motif ? motif : null,
      };
    })
  );
}

/** Annule le paiement valide le plus récent avec ce motif. */
export async function annulerPlusRecent(
  p: Page,
  motif: string,
  o: { valider?: boolean } = {}
): Promise<void> {
  let champ = p.getByTestId("motif-annulation");
  if (!(await champ.isVisible().catch(() => false))) {
    await p.getByTestId("btn-annuler-paiement").first().click();
    champ = p.getByTestId("motif-annulation");
    await champ.waitFor({ state: "visible" });
  }
  await champ.fill(motif);
  if (o.valider === false) return;

  await p.getByTestId("btn-confirmer-annulation").click();
  await champ.waitFor({ state: "hidden", timeout: 30_000 });
}

/** Clique sur l'export CSV pour la période donnée et renvoie le contenu. */
export async function exporterCsv(
  p: Page,
  periode: "mois" | "annee" | "tout"
): Promise<string> {
  const labels: Record<typeof periode, string> = {
    mois: "Ce mois",
    annee: "Cette année",
    tout: "Tout",
  };
  await p.getByRole("combobox").last().click();
  await p.getByRole("option", { name: labels[periode], exact: true }).click();

  const telechargement = p.waitForEvent("download");
  await p.getByTestId("btn-export-csv").click();
  const download = await telechargement;
  const chemin = await download.path();
  if (!chemin) throw new Error("Téléchargement CSV sans chemin local.");
  return readFile(chemin, "utf8");
}
