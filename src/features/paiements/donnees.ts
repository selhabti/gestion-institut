// =============================================================================
// Fichier : src/features/paiements/donnees.ts
// Rôle    : Accès aux données de paiement Attanzil V2.
//           Toutes les règles de calcul viennent de regles.ts.
//           Écritures exposées : encaisser, annuler, enregistrerPlan.
//           Zayed n'utilise pas ce module.
// =============================================================================

import {
  annulerPaiement,
  situationPlan,
  verifierModificationPlan,
  verifierPlan,
  type Echeance,
  type Paiement,
  type SituationPlan,
} from "./regles.ts";

export interface ClientDonnees {
  from: (table: string) => any;
  auth?: {
    getUser: () => PromiseLike<{
      data: {
        user: {
          id: string;
          email?: string | null;
          user_metadata?: { name?: string | null };
        } | null;
      };
    }>;
  };
  schema?: (schemaName: string) => { from: (table: string) => any };
}

export interface OptionsDonnees {
  client: ClientDonnees;
  estAttanzil: () => boolean;
  aujourdhui: () => string;
  notifier?: (message: string) => void;
}

let optionsDonnees: OptionsDonnees | null = null;

/**
 * Point d'injection utilisé par l'application et par les tests.
 * En production : client Neon + date Europe/Paris + toast.
 */
export const configurerDonnees = (options: OptionsDonnees): void => {
  optionsDonnees = options;
};

const opts = (): OptionsDonnees => {
  if (!optionsDonnees) {
    throw new Error("donnees.ts non configuré.");
  }
  return optionsDonnees;
};

const db = (): ClientDonnees => opts().client;

const notifier = (message: string): void => {
  opts().notifier?.(message);
};

export interface Exclusion {
  memberId: string;
  month: string;
  reason: string | null;
}

export interface Auteur {
  id: string;
  nom: string;
}

export interface DonneesPaiements {
  echeances: Echeance[];
  paiements: Paiement[];
  exclusions: Exclusion[];
  auteurs: Map<string, string>;
}

export interface LigneEncaissement {
  /** UUID généré à l'ouverture de la fenêtre d'encaissement. */
  id: string;
  memberId: string;
  montant: number;
  echeanceId: string | null;
  mois: string | null;
  mode: string | null;
}

export type EcheanceInput = Pick<
  Echeance,
  "numero" | "montant" | "dateEcheance"
> & { id?: string };

export type SchemaPaiements = "nouveau" | "ancien";

let schemaPaiements: SchemaPaiements | null = null;
let detectionSchema: Promise<SchemaPaiements> | null = null;

/** Détection unique (mise en cache) de la migration V2. */
export const detecterSchemaPaiements = async (): Promise<SchemaPaiements> => {
  if (schemaPaiements) return schemaPaiements;
  if (detectionSchema) return detectionSchema;

  detectionSchema = (async () => {
    const { error } = await db()
      .from("payments")
      .select("id,echeance_id,statut,paye_le")
      .limit(1);
    if (error) {
      const texte = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
      if (
        texte.includes("42703") ||
        texte.includes("does not exist") ||
        texte.includes("could not find")
      ) {
        schemaPaiements = "ancien";
        return "ancien";
      }
      throw error;
    }
    schemaPaiements = "nouveau";
    return "nouveau";
  })();

  try {
    return await detectionSchema;
  } finally {
    detectionSchema = null;
  }
};

export const reinitialiserSchemaPaiements = (): void => {
  schemaPaiements = null;
  detectionSchema = null;
};

const attanzilSeulement = (): void => {
  if (!opts().estAttanzil()) {
    throw new Error("Les paiements V2 sont réservés à Attanzil.");
  }
};

const exigerSchemaNouveau = async (): Promise<void> => {
  if ((await detecterSchemaPaiements()) !== "nouveau") {
    const message =
      "Nouvelle gestion des paiements indisponible : migration de la base en attente.";
    notifier(message);
    throw new Error(message);
  }
};

export const aujourdhuiParis = (): string => opts().aujourdhui();

const jour = (value: unknown): string =>
  value instanceof Date
    ? value.toISOString().slice(0, 10)
    : String(value ?? "").slice(0, 10);

const iso = (value: unknown): string => {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
};

const chargerAuteurs = async (): Promise<Map<string, string>> => {
  const auteurs = new Map<string, string>();

  // Le nom vient prioritairement de neon_auth."user" (name, sinon email).
  try {
    const schema = db().schema;
    if (schema) {
      const { data, error } = await schema("neon_auth")
        .from("user")
        .select("id,name,email");
      if (!error && data) {
        for (const row of data as {
          id: string;
          name?: string | null;
          email?: string | null;
        }[]) {
          auteurs.set(row.id, row.name?.trim() || row.email || "—");
        }
      }
    }
  } catch {
    // Repli ci-dessous : user_roles (certaines installations n'exposent pas neon_auth).
  }

  if (auteurs.size === 0) {
    const { data, error } = await db()
      .from("user_roles")
      .select("user_id,name,email");
    if (!error) {
      for (const row of (data ?? []) as {
        user_id: string;
        name: string | null;
        email: string | null;
      }[]) {
        auteurs.set(row.user_id, row.name?.trim() || row.email || "—");
      }
    }
  }

  return auteurs;
};

export const chargerEcheances = async (
  memberId?: string
): Promise<Echeance[]> => {
  let query = db()
    .from("payment_plan")
    .select("id,member_id,number,amount,due_date")
    .order("number", { ascending: true });
  if (memberId) query = query.eq("member_id", memberId);

  const { data, error } = await query;
  if (error) throw error;

  return ((data ?? []) as {
    id: string;
    member_id: string;
    number: number;
    amount: number;
    due_date: string | Date;
  }[]).map((row) => ({
    id: row.id,
    memberId: row.member_id,
    numero: Number(row.number),
    montant: Number(row.amount),
    dateEcheance: jour(row.due_date),
  }));
};

export const chargerPaiements = async (
  memberId?: string
): Promise<Paiement[]> => {
  const auteurs = await chargerAuteurs();
  let query = db()
    .from("payments")
    .select(
      "id,member_id,amount,paye_le,echeance_id,mois,statut,annule_le,annule_par,motif_annulation,payment_mode,created_by"
    )
    .order("paye_le", { ascending: false });
  if (memberId) query = query.eq("member_id", memberId);

  const { data, error } = await query;
  if (error) throw error;

  return ((data ?? []) as {
    id: string;
    member_id: string;
    amount: number;
    paye_le: string | Date;
    echeance_id: string | null;
    mois: string | null;
    statut: "valide" | "annule";
    annule_le: string | Date | null;
    annule_par: string | null;
    motif_annulation: string | null;
    payment_mode: string | null;
    created_by: string | null;
  }[]).map((row) => ({
    id: row.id,
    memberId: row.member_id,
    montant: Number(row.amount),
    payeLe: iso(row.paye_le),
    par: row.created_by ? auteurs.get(row.created_by) ?? null : null,
    mode: row.payment_mode ?? null,
    echeanceId: row.echeance_id,
    mois: row.mois,
    statut: row.statut,
    annuleLe: row.annule_le ? iso(row.annule_le) : null,
    annulePar: row.annule_par
      ? auteurs.get(row.annule_par) ?? null
      : null,
    motif: row.motif_annulation,
  }));
};

export const chargerExclusions = async (): Promise<Exclusion[]> => {
  const { data, error } = await db()
    .from("payment_exclusions")
    .select("member_id,month,reason");
  if (error) throw error;

  return ((data ?? []) as {
    member_id: string;
    month: string;
    reason: string | null;
  }[]).map((row) => ({
    memberId: row.member_id,
    month: row.month,
    reason: row.reason,
  }));
};

export const chargerDonneesPaiements = async (
  memberId?: string
): Promise<DonneesPaiements> => {
  try {
    const [echeances, paiements, exclusions, auteurs] = await Promise.all([
      chargerEcheances(memberId),
      chargerPaiements(memberId),
      chargerExclusions(),
      chargerAuteurs(),
    ]);
    return { echeances, paiements, exclusions, auteurs };
  } catch (error) {
    notifier("Impossible de charger les paiements");
    throw error;
  }
};

export const situationPour = (
  memberId: string,
  donnees: DonneesPaiements,
  aujourdhui = aujourdhuiParis()
): SituationPlan =>
  situationPlan(
    donnees.echeances.filter((e) => e.memberId === memberId),
    donnees.paiements.filter((p) => p.memberId === memberId),
    aujourdhui
  );

export const encaisser = async (
  lignes: LigneEncaissement[]
): Promise<void> => {
  attanzilSeulement();
  await exigerSchemaNouveau();
  if (lignes.length === 0) throw new Error("Aucune ligne à encaisser.");
  if (new Set(lignes.map((l) => l.id)).size !== lignes.length) {
    throw new Error("Identifiants de paiement dupliqués.");
  }

  const auth = db().auth;
  if (!auth) throw new Error("Client d'authentification indisponible.");
  const {
    data: { user },
  } = await auth.getUser();

  const { error } = await db().from("payments").insert(
    lignes.map((ligne) => ({
      id: ligne.id,
      member_id: ligne.memberId,
      payment_date: aujourdhuiParis(),
      amount: ligne.montant,
      payment_mode: ligne.mode,
      echeance_id: ligne.echeanceId,
      mois: ligne.mois,
      statut: "valide",
      created_by: user?.id ?? null,
    }))
  );

  if (error) {
    notifier("Impossible d'enregistrer l'encaissement");
    throw error;
  }
};

export const annuler = async (
  paiement: Paiement,
  motif: string
): Promise<Paiement> => {
  attanzilSeulement();
  await exigerSchemaNouveau();
  if (!motif.trim()) {
    notifier("Le motif d'annulation est obligatoire");
    throw new Error("Le motif d'annulation est obligatoire.");
  }

  const auth = db().auth;
  if (!auth) throw new Error("Client d'authentification indisponible.");
  const {
    data: { user },
  } = await auth.getUser();
  if (!user) {
    notifier("Session expirée : reconnexion nécessaire");
    throw new Error("Utilisateur non authentifié.");
  }

  const par = user.user_metadata?.name?.trim() || user.email || "—";
  const annule = annulerPaiement(
    paiement,
    par,
    motif,
    new Date().toISOString()
  );

  const { error } = await db()
    .from("payments")
    .update({
      statut: "annule",
      annule_le: annule.annuleLe,
      annule_par: user.id,
      motif_annulation: annule.motif,
    })
    .eq("id", paiement.id);

  if (error) {
    notifier("Impossible d'annuler le paiement");
    throw error;
  }

  return { ...annule, annulePar: par };
};

export const enregistrerPlan = async (
  memberId: string,
  echeances: EcheanceInput[]
): Promise<Echeance[]> => {
  attanzilSeulement();
  await exigerSchemaNouveau();
  const erreurs = verifierPlan(echeances);
  if (erreurs.length > 0) {
    notifier(erreurs[0]);
    throw new Error(erreurs.join(" "));
  }

  const [anciennes, paiements] = await Promise.all([
    chargerEcheances(memberId),
    chargerPaiements(memberId),
  ]);
  const erreursModification = verifierModificationPlan(
    anciennes,
    echeances,
    paiements
  );
  if (erreursModification.length > 0) {
    notifier(erreursModification[0]);
    throw new Error(erreursModification.join(" "));
  }

  const payees = new Set(
    paiements
      .filter((p) => p.statut === "valide" && p.echeanceId)
      .map((p) => p.echeanceId as string)
  );
  const ancienneParNumero = new Map(anciennes.map((e) => [e.numero, e]));
  const nouveauxNumeros = new Set(echeances.map((e) => e.numero));

  const rows = echeances
    .filter((e) => {
      const ancienne = ancienneParNumero.get(e.numero);
      return !ancienne || !payees.has(ancienne.id);
    })
    .map((e) => ({
      id:
        ancienneParNumero.get(e.numero)?.id ??
        e.id ??
        crypto.randomUUID(),
      member_id: memberId,
      number: e.numero,
      amount: e.montant,
      due_date: e.dateEcheance,
    }));

  if (rows.length > 0) {
    const { error } = await db()
      .from("payment_plan")
      .upsert(rows, { onConflict: "member_id,number" });
    if (error) {
      notifier("Impossible d'enregistrer le plan");
      throw error;
    }
  }

  const supprimables = anciennes
    .filter((e) => !nouveauxNumeros.has(e.numero) && !payees.has(e.id))
    .map((e) => e.id);
  if (supprimables.length > 0) {
    const { error } = await db()
      .from("payment_plan")
      .delete()
      .in("id", supprimables);
    if (error) {
      notifier("Impossible de supprimer une échéance non payée");
      throw error;
    }
  }

  return chargerEcheances(memberId);
};
