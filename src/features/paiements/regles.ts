// =============================================================================
// Fichier : src/features/paiements/regles.ts
// Rôle    : Règles pures de gestion des paiements, communes à tous les écrans :
//           - plans d'apurement (5 échéances maximum, une par mois) ;
//           - statut de chaque échéance : à venir, à payer, en retard, payée ;
//           - répartition d'un encaissement sur les échéances les plus anciennes ;
//           - cotisations mensuelles par groupe ;
//           - annulation sans suppression (historique conservé) ;
//           - export CSV (séparateur ;, virgule décimale, heure de Paris).
//           Tous les calculs se font en centimes. Aucune dépendance à la base.
// Auteur  : Saïd
// Date    : 2026-12-04
// =============================================================================

export const MAX_ECHEANCES = 5;

export type StatutEcheance = "a_venir" | "a_payer" | "en_retard" | "payee";
export type StatutEleve = "sans_plan" | "solde" | "en_retard" | "a_payer" | "a_jour";
export type StatutMois = "exclu" | "payee" | "a_payer" | "en_retard" | "a_venir";

export interface Echeance {
  id: string;
  memberId: string;
  numero: number;
  montant: number; // euros
  dateEcheance: string; // YYYY-MM-DD, premier jour du mois de l'échéance
}

export interface Paiement {
  id: string;
  memberId: string;
  montant: number; // euros
  payeLe: string; // ISO 8601 avec heure
  par: string | null; // nom ou identifiant de la personne qui a encaissé
  mode: string | null;
  echeanceId: string | null; // paiement d'une échéance de plan
  mois: string | null; // YYYY-MM : paiement d'une cotisation mensuelle
  statut: "valide" | "annule";
  annuleLe: string | null;
  annulePar: string | null;
  motif: string | null;
}

export interface EtatEcheance {
  echeance: Echeance;
  statut: StatutEcheance;
  payeCents: number;
  resteCents: number;
  partiel: boolean;
}

export interface SituationPlan {
  statut: StatutEleve;
  totalCents: number;
  payeCents: number;
  resteCents: number;
  nbEnRetard: number;
  retardCents: number;
  prochaine: EtatEcheance | null;
  echeances: EtatEcheance[];
}

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

export const centimes = (euros: number): number => Math.round(euros * 100);
export const euros = (cents: number): number => cents / 100;

const estDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Dernier jour du mois de `date` (YYYY-MM-DD). */
export const finDeMois = (date: string): string => {
  const [y, m] = date.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
};

const moisDe = (date: string) => date.slice(0, 7);

const ajouterMois = (ym: string, n: number): string => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

const valides = (paiements: Paiement[]) => paiements.filter((p) => p.statut === "valide");

// ---------------------------------------------------------------------------
// Échéances et plans
// ---------------------------------------------------------------------------

/** `aujourdhui` est la date locale (Europe/Paris) au format YYYY-MM-DD, fournie par l'appelant. */
export const etatEcheance = (e: Echeance, paiements: Paiement[], aujourdhui: string): EtatEcheance => {
  const montantCents = centimes(e.montant);
  const payeCents = valides(paiements)
    .filter((p) => p.echeanceId === e.id)
    .reduce((s, p) => s + centimes(p.montant), 0);
  const resteCents = Math.max(0, montantCents - payeCents);
  let statut: StatutEcheance;
  if (resteCents === 0) statut = "payee";
  else if (aujourdhui < e.dateEcheance) statut = "a_venir";
  else if (aujourdhui <= finDeMois(e.dateEcheance)) statut = "a_payer";
  else statut = "en_retard";
  return { echeance: e, statut, payeCents, resteCents, partiel: payeCents > 0 && resteCents > 0 };
};

export const situationPlan = (echeances: Echeance[], paiements: Paiement[], aujourdhui: string): SituationPlan => {
  const tries = [...echeances].sort((a, b) => a.numero - b.numero);
  const etats = tries.map((e) => etatEcheance(e, paiements, aujourdhui));
  const totalCents = etats.reduce((s, x) => s + centimes(x.echeance.montant), 0);
  const payeCents = etats.reduce((s, x) => s + Math.min(x.payeCents, centimes(x.echeance.montant)), 0);
  const resteCents = totalCents - payeCents;
  const retards = etats.filter((x) => x.statut === "en_retard");
  let statut: StatutEleve;
  if (etats.length === 0) statut = "sans_plan";
  else if (resteCents === 0) statut = "solde";
  else if (retards.length > 0) statut = "en_retard";
  else if (etats.some((x) => x.statut === "a_payer")) statut = "a_payer";
  else statut = "a_jour";
  return {
    statut,
    totalCents,
    payeCents,
    resteCents,
    nbEnRetard: retards.length,
    retardCents: retards.reduce((s, x) => s + x.resteCents, 0),
    prochaine: etats.find((x) => x.statut !== "payee") ?? null,
    echeances: etats,
  };
};

/** Erreurs d'un plan (liste vide = plan valide). */
export const verifierPlan = (echeances: Pick<Echeance, "numero" | "montant" | "dateEcheance">[]): string[] => {
  const err: string[] = [];
  const n = echeances.length;
  if (n < 1) err.push("Un plan contient au moins une échéance.");
  if (n > MAX_ECHEANCES) err.push(`Un plan contient au plus ${MAX_ECHEANCES} échéances.`);
  const tries = [...echeances].sort((a, b) => a.numero - b.numero);
  tries.forEach((e, k) => {
    if (e.numero !== k + 1) err.push("Les échéances doivent être numérotées de 1 à n, sans trou.");
    if (!(centimes(e.montant) > 0)) err.push(`Échéance ${e.numero} : montant invalide.`);
    if (!estDate(e.dateEcheance) || e.dateEcheance.slice(8) !== "01") err.push(`Échéance ${e.numero} : la date doit être le 1er d'un mois.`);
    if (k > 0 && moisDe(e.dateEcheance) <= moisDe(tries[k - 1].dateEcheance)) err.push("Une échéance par mois, dans l'ordre chronologique.");
  });
  return [...new Set(err)];
};

/** Plan proposé : total réparti en `nb` mensualités à partir de `premierMois` (YYYY-MM), centimes ajustés sur la dernière. */
export const proposerPlan = (totalEuros: number, nb: number, premierMois: string): Pick<Echeance, "numero" | "montant" | "dateEcheance">[] => {
  if (nb < 1 || nb > MAX_ECHEANCES) throw new Error(`Nombre d'échéances entre 1 et ${MAX_ECHEANCES}.`);
  const total = centimes(totalEuros);
  const base = Math.floor(total / nb);
  return Array.from({ length: nb }, (_, k) => ({
    numero: k + 1,
    montant: euros(k === nb - 1 ? total - base * (nb - 1) : base),
    dateEcheance: `${ajouterMois(premierMois, k)}-01`,
  }));
};

/**
 * Modification d'un plan existant : les échéances déjà (même partiellement) payées
 * ne peuvent être ni supprimées ni modifiées. Renvoie la liste des erreurs.
 */
export const verifierModificationPlan = (
  ancien: Echeance[],
  nouveau: Pick<Echeance, "numero" | "montant" | "dateEcheance">[],
  paiements: Paiement[]
): string[] => {
  const err = verifierPlan(nouveau);
  for (const e of ancien) {
    const paye = valides(paiements).some((p) => p.echeanceId === e.id);
    if (!paye) continue;
    const meme = nouveau.find((x) => x.numero === e.numero);
    if (!meme) err.push(`Échéance ${e.numero} déjà payée : elle ne peut pas être supprimée.`);
    else if (centimes(meme.montant) !== centimes(e.montant) || meme.dateEcheance !== e.dateEcheance) {
      err.push(`Échéance ${e.numero} déjà payée : elle ne peut pas être modifiée.`);
    }
  }
  return err;
};

/**
 * Répartit un encaissement sur les échéances non soldées, de la plus ancienne à la plus récente.
 * Refuse un montant nul ou supérieur au reste dû.
 */
export const repartirPaiement = (
  montantEuros: number,
  echeances: Echeance[],
  paiements: Paiement[],
  aujourdhui: string
): { echeanceId: string; montant: number }[] => {
  let reste = centimes(montantEuros);
  if (!(reste > 0)) throw new Error("Montant invalide.");
  const s = situationPlan(echeances, paiements, aujourdhui);
  if (reste > s.resteCents) throw new Error(`Le montant dépasse le reste dû (${euros(s.resteCents).toFixed(2)} €).`);
  const res: { echeanceId: string; montant: number }[] = [];
  for (const x of s.echeances) {
    if (reste === 0) break;
    if (x.resteCents === 0) continue;
    const part = Math.min(reste, x.resteCents);
    res.push({ echeanceId: x.echeance.id, montant: euros(part) });
    reste -= part;
  }
  return res;
};

// ---------------------------------------------------------------------------
// Cotisations mensuelles
// ---------------------------------------------------------------------------

export const etatMois = (
  memberId: string,
  mois: string,
  tarifEuros: number,
  paiements: Paiement[],
  exclu: boolean,
  aujourdhui: string
): { statut: StatutMois; payeCents: number; resteCents: number } => {
  const payeCents = valides(paiements)
    .filter((p) => p.memberId === memberId && p.mois === mois)
    .reduce((s, p) => s + centimes(p.montant), 0);
  const resteCents = Math.max(0, centimes(tarifEuros) - payeCents);
  if (exclu) return { statut: "exclu", payeCents, resteCents: 0 };
  const courant = moisDe(aujourdhui);
  let statut: StatutMois;
  if (resteCents === 0) statut = "payee";
  else if (mois > courant) statut = "a_venir";
  else if (mois === courant) statut = "a_payer";
  else statut = "en_retard";
  return { statut, payeCents, resteCents };
};

// ---------------------------------------------------------------------------
// Annulation et historique
// ---------------------------------------------------------------------------

export const annulerPaiement = (p: Paiement, par: string, motif: string, maintenant: string): Paiement => {
  if (p.statut === "annule") throw new Error("Ce paiement est déjà annulé.");
  if (!motif.trim()) throw new Error("Le motif d'annulation est obligatoire.");
  return { ...p, statut: "annule", annuleLe: maintenant, annulePar: par, motif: motif.trim() };
};

/** Historique d'un élève, du plus récent au plus ancien, paiements annulés compris. */
export const historique = (paiements: Paiement[], memberId: string): Paiement[] =>
  paiements.filter((p) => p.memberId === memberId).sort((a, b) => (a.payeLe < b.payeLe ? 1 : a.payeLe > b.payeLe ? -1 : 0));

// ---------------------------------------------------------------------------
// Export CSV
// ---------------------------------------------------------------------------

export interface LigneExport {
  paiement: Paiement;
  eleve: string;
  groupe: string;
  objet: string; // ex. « Échéance 2/5 » ou « Cotisation novembre 2026 »
}

const PARIS = "Europe/Paris";

const dateParis = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));

const heureParis = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

const champ = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

const montantFr = (e: number) => (centimes(e) / 100).toFixed(2).replace(".", ",");

export const exporterCsv = (lignes: LigneExport[]): string => {
  const entete = ["Date", "Heure", "Élève", "Groupe", "Objet", "Montant (€)", "Mode", "Statut", "Encaissé par", "Annulé le", "Annulé par", "Motif"];
  const corps = [...lignes]
    .sort((a, b) => (a.paiement.payeLe < b.paiement.payeLe ? -1 : 1))
    .map(({ paiement: p, eleve, groupe, objet }) =>
      [
        dateParis(p.payeLe),
        heureParis(p.payeLe),
        eleve,
        groupe,
        objet,
        montantFr(p.montant),
        p.mode ?? "",
        p.statut === "valide" ? "Valide" : "Annulé",
        p.par ?? "",
        p.annuleLe ? `${dateParis(p.annuleLe)} ${heureParis(p.annuleLe)}` : "",
        p.annulePar ?? "",
        p.motif ?? "",
      ]
        .map(champ)
        .join(";")
    );
  return "﻿" + [entete.join(";"), ...corps].join("\r\n") + "\r\n";
};
