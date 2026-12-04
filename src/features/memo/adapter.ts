// =============================================================================
// Fichier : src/features/memo/adapter.ts
// Rôle    : Passerelle entre la base V3 (`suivi_eleves`, `seances_suivi`,
//           `quran_ayahs`, `quran_rubs`) et la logique pure de `tour.ts`.
//           Aucun import de `@/lib/supabase` ici : les sources de données sont
//           injectées, ce qui garde les conversions testables sous Node.
// =============================================================================

import type {
  Ayah,
  Brouillon,
  Eleve,
  Mode,
  Plage,
  Referentiel,
  Saisie,
  Seance,
  Sens,
} from "./tour";

export type Riwaya = "hafs" | "warsh";

export const WARSH_MESSAGE = "Suivi Warsh bientôt disponible";

export class WarshIndisponibleError extends Error {
  readonly code = "WARSH_INDISPONIBLE";

  constructor() {
    super(WARSH_MESSAGE);
    this.name = "WarshIndisponibleError";
  }
}

export interface RubRow {
  start_surah: number;
  start_ayah: number;
}

/** Source minimale nécessaire pour construire le référentiel Hafs. */
export interface SourceReferentiel {
  chargerAyahs(riwaya: Riwaya): Promise<Ayah[]>;
  chargerRubsHafs(): Promise<RubRow[]>;
}

export interface SuiviEleveRow {
  eleve_id: string;
  riwaya: string;
  sens: string;
  mode: string;
  debut_sourate: number;
  debut_verset: number;
  parts_par_semaine: number;
  duree_tour: number;
  plafond_pages: number | string;
  max_consolidation: number;
  acquis_initial: unknown;
  created_at?: string;
  updated_at?: string;
}

export interface SeanceRow {
  id?: string;
  eleve_id: string;
  samedi: string;
  brouillon: unknown;
  saisie: unknown;
  note?: number | null;
  commentaire?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SeanceSuivi extends Seance {
  note: number | null;
  commentaire: string | null;
}

const MODES: Mode[] = ["page", "sourate", "quart", "libre"];

const cleVerset = (sourate: number, verset: number) => `${sourate}:${verset}`;

export const normaliserRiwaya = (value: unknown): Riwaya => {
  const texte = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (texte === "warsh") return "warsh";
  if (texte === "hafs" || texte === "") return "hafs";
  throw new Error(`Riwaya inconnue : ${String(value)}`);
};

export const assurerRiwayaSupportee = (value: unknown): "hafs" => {
  const riwaya = normaliserRiwaya(value);
  if (riwaya === "warsh") throw new WarshIndisponibleError();
  return "hafs";
};

export const estSamedi = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(`${value}T00:00:00Z`).getUTCDay() === 6;

export const construireReferentiel = (
  ayahs: Ayah[],
  rubs: RubRow[]
): Referentiel => {
  if (ayahs.length === 0) {
    throw new Error("Référentiel vide : aucun verset chargé.");
  }

  const triees = [...ayahs].sort(
    (a, b) => a.sourate - b.sourate || a.verset - b.verset
  );
  const index = new Map<string, number>();
  triees.forEach((ayah, position) => {
    const cle = cleVerset(ayah.sourate, ayah.verset);
    if (index.has(cle)) {
      throw new Error(`Verset dupliqué dans le référentiel : ${cle}`);
    }
    index.set(cle, position);
  });

  const quartDebuts = rubs
    .map((rub) => {
      const position = index.get(cleVerset(rub.start_surah, rub.start_ayah));
      if (position === undefined) {
        throw new Error(
          `Début de quart introuvable : ${rub.start_surah}:${rub.start_ayah}`
        );
      }
      return position;
    })
    .sort((a, b) => a - b);

  for (let i = 1; i < quartDebuts.length; i++) {
    if (quartDebuts[i] === quartDebuts[i - 1]) {
      throw new Error("Deux quarts commencent sur le même verset.");
    }
  }
  if (quartDebuts.length > 0 && quartDebuts[0] !== 0) {
    throw new Error("Le premier quart doit commencer sur le premier verset.");
  }

  return { ayahs: triees, quartDebuts };
};

export const indexDepuisSourateVerset = (
  ref: Referentiel,
  sourate: number,
  verset: number
): number => {
  const position = ref.ayahs.findIndex(
    (ayah) => ayah.sourate === sourate && ayah.verset === verset
  );
  if (position < 0) {
    throw new Error(`Verset introuvable : ${sourate}:${verset}`);
  }
  return position;
};

export const sourateVersetDepuisIndex = (
  ref: Referentiel,
  index: number
): { sourate: number; verset: number } => {
  if (!Number.isInteger(index) || index < 0 || index >= ref.ayahs.length) {
    throw new Error(`Index de verset hors référentiel : ${index}`);
  }
  const { sourate, verset } = ref.ayahs[index];
  return { sourate, verset };
};

export const normaliserPlages = (value: unknown): Plage[] => {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error("acquis_initial doit être un tableau de plages.");
  }

  return value
    .map((item, position) => {
      if (!item || typeof item !== "object") {
        throw new Error(`Plage acquise invalide à la position ${position}.`);
      }
      const de = (item as { de?: unknown }).de;
      const a = (item as { a?: unknown }).a;
      if (!Number.isInteger(de) || !Number.isInteger(a)) {
        throw new Error("Une plage acquise doit contenir des index entiers.");
      }
      if ((de as number) < 0 || (a as number) < (de as number)) {
        throw new Error("Une plage acquise doit vérifier 0 <= de <= a.");
      }
      return { de: de as number, a: a as number };
    })
    .sort((x, y) => x.de - y.de);
};

export const eleveDepuisLigne = (
  row: SuiviEleveRow,
  ref: Referentiel
): Eleve => {
  const sens = row.sens === "remontee" ? "remontee" : row.sens === "avant" ? "avant" : null;
  if (!sens) throw new Error(`Sens inconnu : ${row.sens}`);

  const mode = MODES.includes(row.mode as Mode) ? (row.mode as Mode) : null;
  if (!mode) throw new Error(`Mode inconnu : ${row.mode}`);

  const debut = indexDepuisSourateVerset(
    ref,
    row.debut_sourate,
    row.debut_verset
  );
  const acquisInitial = normaliserPlages(row.acquis_initial);
  for (const plage of acquisInitial) {
    if (plage.a >= ref.ayahs.length) {
      throw new Error("Une plage acquise dépasse le référentiel.");
    }
  }

  const plafondPages = Number(row.plafond_pages);
  if (!Number.isFinite(plafondPages) || plafondPages <= 0) {
    throw new Error("Plafond de pages invalide.");
  }

  return {
    sens: sens as Sens,
    mode,
    debut,
    partsParSemaine: row.parts_par_semaine,
    dureeTour: row.duree_tour,
    plafondPages,
    maxConsolidation: row.max_consolidation,
    acquisInitial,
  };
};

export const ligneDepuisEleve = (
  eleveId: string,
  riwaya: Riwaya,
  eleve: Eleve,
  ref: Referentiel
): SuiviEleveRow => {
  const { sourate, verset } = sourateVersetDepuisIndex(ref, eleve.debut);
  return {
    eleve_id: eleveId,
    riwaya,
    sens: eleve.sens,
    mode: eleve.mode,
    debut_sourate: sourate,
    debut_verset: verset,
    parts_par_semaine: eleve.partsParSemaine,
    duree_tour: eleve.dureeTour,
    plafond_pages: eleve.plafondPages,
    max_consolidation: eleve.maxConsolidation,
    acquis_initial: normaliserPlages(eleve.acquisInitial),
    updated_at: new Date().toISOString(),
  };
};

export const seanceDepuisLigne = (row: SeanceRow): SeanceSuivi => {
  if (!row.brouillon || typeof row.brouillon !== "object") {
    throw new Error("Brouillon de séance invalide.");
  }
  const brouillon = {
    ...(row.brouillon as Brouillon),
    samedi: String(row.samedi).slice(0, 10),
  };
  return {
    brouillon,
    saisie: (row.saisie as Saisie | null | undefined) ?? null,
    note: row.note ?? null,
    commentaire: row.commentaire ?? null,
  };
};

export const ligneDepuisSeance = (
  eleveId: string,
  seance: Seance,
  note: number | null = null,
  commentaire: string | null = null
): SeanceRow => ({
  eleve_id: eleveId,
  samedi: seance.brouillon.samedi,
  brouillon: seance.brouillon,
  saisie: seance.saisie,
  note,
  commentaire,
  updated_at: new Date().toISOString(),
});

const cachesParSource = new WeakMap<
  SourceReferentiel,
  Map<Riwaya, Promise<Referentiel>>
>();

export const chargerReferentiel = (
  riwaya: unknown,
  source: SourceReferentiel
): Promise<Referentiel> => {
  const supportee = assurerRiwayaSupportee(riwaya);
  let cache = cachesParSource.get(source);
  if (!cache) {
    cache = new Map();
    cachesParSource.set(source, cache);
  }

  const existant = cache.get(supportee);
  if (existant) return existant;

  const promesse = (async () => {
    const [ayahs, rubs] = await Promise.all([
      source.chargerAyahs(supportee),
      source.chargerRubsHafs(),
    ]);
    return construireReferentiel(ayahs, rubs);
  })();

  cache.set(supportee, promesse);
  void promesse.catch(() => {
    if (cache.get(supportee) === promesse) cache.delete(supportee);
  });
  return promesse;
};
