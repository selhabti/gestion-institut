// =============================================================================
// Fichier : src/features/memo/tour.ts
// Rôle    : Logique pure du suivi de mémorisation V3 :
//           - parts hebdomadaires flexibles (page, sourate, quart, libre ;
//             en avançant ou en remontant les sourates) ;
//           - consolidation des parties nouvelles (test à 1 puis 2 semaines) ;
//           - tour de révision permanent : tout l'acquis consolidé est révisé
//             en `dureeTour` semaines, la portion grandit avec l'acquis ;
//           - rattrapage la semaine suivante de tout passage raté.
//           Aucune dépendance à la base : un référentiel de versets est fourni
//           en entrée (index = ordre du mushaf, 0-based).
// Auteur  : Saïd
// Date    : 2026-11-29
// =============================================================================

export type Mode = "page" | "sourate" | "quart" | "libre";
export type Sens = "avant" | "remontee";

export interface Ayah {
  sourate: number;
  verset: number;
  page: number;
}

export interface Referentiel {
  /** Tous les versets dans l'ordre du mushaf. */
  ayahs: Ayah[];
  /** Index du premier verset de chaque quart de hizb, croissant, commence à 0. */
  quartDebuts: number[];
}

/** Plage d'index de versets, bornes incluses, de <= a. */
export interface Plage {
  de: number;
  a: number;
}

export interface Eleve {
  sens: Sens;
  mode: Mode;
  /** Index du verset où commence le parcours de l'élève. */
  debut: number;
  /** Nombre d'unités (pages, sourates, quarts) proposées par semaine. */
  partsParSemaine: number;
  /** Durée visée d'un tour complet de révision, en semaines. */
  dureeTour: number;
  /** Portion de tour maximale par semaine, en pages. */
  plafondPages: number;
  /** Nombre maximal de tests de consolidation par samedi. */
  maxConsolidation: number;
  /** Ce que l'élève savait déjà au démarrage du suivi (entre directement dans le tour). */
  acquisInitial: Plage[];
}

export interface Morceau {
  id: string;
  plage: Plage;
  statut: "consolidation" | "acquis";
  etape: 1 | 2;
  /** Samedi du prochain test de consolidation (null une fois acquis). */
  prochainTest: string | null;
}

export interface Rattrapage {
  id: string;
  plages: Plage[];
  prochainTest: string;
}

export interface Etat {
  morceaux: Morceau[];
  rattrapages: Rattrapage[];
  /** Clé d'ordre du prochain verset à réviser dans le tour (null = début du tour). */
  curseurTour: number | null;
  toursFaits: number;
}

export interface ItemConsolidation {
  type: "morceau" | "rattrapage";
  id: string;
  plages: Plage[];
}

export interface BlocTour {
  plages: Plage[];
  pages: number;
  curseurApres: number | null;
  finDeTour: boolean;
  numero: number;
  semaine: number;
  nbSemaines: number;
}

export interface Brouillon {
  samedi: string;
  part: Plage | null;
  consolidation: ItemConsolidation[];
  tour: BlocTour | null;
}

export type ResultatPart = "valide" | "partiel" | "refaire" | "passe";

export interface Saisie {
  absent: boolean;
  /** La part réellement travaillée (le prof peut modifier la proposition). */
  part: { plage: Plage; resultat: ResultatPart; atteint: number | null } | null;
  /** Résultat par id d'item de consolidation : true réussi, false raté, null non testé. */
  consolidation: Record<string, boolean | null>;
  tour: boolean | null;
}

export interface Seance {
  brouillon: Brouillon;
  saisie: Saisie | null;
}

export const QUART_EN_PAGES = 2.5;
const EPS = 1e-6;

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

export const ajouterSemaines = (samedi: string, n: number): string => {
  const [y, m, d] = samedi.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + 7 * n));
  return date.toISOString().slice(0, 10);
};

const cache = new WeakMap<Referentiel, { poids: number[]; poidsSourate: Map<number, number>; bornesSourate: Map<number, Plage> }>();

const infos = (ref: Referentiel) => {
  let c = cache.get(ref);
  if (c) return c;
  const parPage = new Map<number, number>();
  for (const a of ref.ayahs) parPage.set(a.page, (parPage.get(a.page) ?? 0) + 1);
  const poids = ref.ayahs.map((a) => 1 / (parPage.get(a.page) ?? 1));
  const poidsSourate = new Map<number, number>();
  const bornesSourate = new Map<number, Plage>();
  ref.ayahs.forEach((a, i) => {
    poidsSourate.set(a.sourate, (poidsSourate.get(a.sourate) ?? 0) + poids[i]);
    const b = bornesSourate.get(a.sourate);
    if (!b) bornesSourate.set(a.sourate, { de: i, a: i });
    else b.a = i;
  });
  c = { poids, poidsSourate, bornesSourate };
  cache.set(ref, c);
  return c;
};

/** Clé d'ordre du parcours : croissante dans l'ordre où l'élève apprend et révise. */
export const cleOrdre = (ref: Referentiel, sens: Sens, i: number): number =>
  sens === "avant" ? i : (1000 - ref.ayahs[i].sourate) * 100000 + ref.ayahs[i].verset;

const arrondi = (x: number) => Math.round(x * 100) / 100;

export const verifierEleve = (e: Eleve): void => {
  if (e.sens === "remontee" && e.mode !== "sourate" && e.mode !== "libre") {
    throw new Error("En remontée, seuls les modes 'sourate' et 'libre' sont pris en charge.");
  }
  if (!(e.dureeTour >= 1) || !(e.plafondPages > 0) || !(e.maxConsolidation >= 1) || !(e.partsParSemaine >= 1)) {
    throw new Error("Réglages élève invalides.");
  }
};

/** Regroupe une suite d'index (dans l'ordre fourni) en plages de versets consécutifs. */
export const compresser = (indices: number[]): Plage[] => {
  const plages: Plage[] = [];
  for (const i of indices) {
    const der = plages[plages.length - 1];
    if (der && i === der.a + 1) der.a = i;
    else plages.push({ de: i, a: i });
  }
  return plages;
};

const couverts = (morceaux: Morceau[]): Set<number> => {
  const s = new Set<number>();
  for (const m of morceaux) for (let i = m.plage.de; i <= m.plage.a; i++) s.add(i);
  return s;
};

// ---------------------------------------------------------------------------
// Acquis et tour
// ---------------------------------------------------------------------------

/** Versets du tour : tout l'acquis consolidé, dans l'ordre du parcours. */
export const sequenceTour = (etat: Etat, eleve: Eleve, ref: Referentiel): number[] => {
  const s = couverts(etat.morceaux.filter((m) => m.statut === "acquis"));
  return [...s].sort((x, y) => cleOrdre(ref, eleve.sens, x) - cleOrdre(ref, eleve.sens, y));
};

export const quantites = (etat: Etat, ref: Referentiel): { totalPages: number; consolidePages: number } => {
  const { poids } = infos(ref);
  const somme = (s: Set<number>) => [...s].reduce((acc, i) => acc + poids[i], 0);
  return {
    totalPages: arrondi(somme(couverts(etat.morceaux))),
    consolidePages: arrondi(somme(couverts(etat.morceaux.filter((m) => m.statut === "acquis")))),
  };
};

/** Portion hebdomadaire visée, en pages : acquis / durée, arrondi au quart de hizb supérieur, plafonné. */
export const portionCible = (acquisPages: number, eleve: Eleve): number => {
  if (acquisPages <= EPS) return 0;
  const quarts = Math.ceil(acquisPages / eleve.dureeTour / QUART_EN_PAGES - EPS);
  return Math.min(eleve.plafondPages, Math.max(1, quarts) * QUART_EN_PAGES);
};

const construireTour = (etat: Etat, eleve: Eleve, ref: Referentiel): BlocTour | null => {
  const { poids, poidsSourate } = infos(ref);
  const seq = sequenceTour(etat, eleve, ref);
  const n = seq.length;
  if (n === 0) return null;
  const total = seq.reduce((acc, i) => acc + poids[i], 0);
  const cible = portionCible(total, eleve);
  const cle = (i: number) => cleOrdre(ref, eleve.sens, i);

  let s = 0;
  if (etat.curseurTour !== null) {
    s = seq.findIndex((i) => cle(i) >= etat.curseurTour!);
    if (s < 0) s = 0;
  }
  let e = s;
  let acc = poids[seq[s]];
  while (acc < cible - EPS && e + 1 < n) {
    e++;
    acc += poids[seq[e]];
  }
  const der = ref.ayahs[seq[e]];
  if ((poidsSourate.get(der.sourate) ?? 0) < 1 - EPS) {
    while (e + 1 < n && ref.ayahs[seq[e + 1]].sourate === der.sourate) acc += poids[seq[++e]];
  } else {
    while (e + 1 < n && ref.ayahs[seq[e + 1]].page === der.page && ref.ayahs[seq[e + 1]].sourate === der.sourate) acc += poids[seq[++e]];
  }
  let reste = 0;
  for (let j = e + 1; j < n; j++) reste += poids[seq[j]];
  if (reste > EPS && reste < 0.25 * cible) {
    acc += reste;
    e = n - 1;
  }
  let avant = 0;
  for (let j = 0; j < s; j++) avant += poids[seq[j]];
  const nbSemaines = Math.max(1, Math.ceil(total / cible - EPS));
  return {
    plages: compresser(seq.slice(s, e + 1)),
    pages: arrondi(acc),
    curseurApres: e + 1 < n ? cle(seq[e + 1]) : null,
    finDeTour: e + 1 >= n,
    numero: etat.toursFaits + 1,
    semaine: Math.min(nbSemaines, Math.floor(avant / cible + EPS) + 1),
    nbSemaines,
  };
};

// ---------------------------------------------------------------------------
// Proposition de la part de la semaine
// ---------------------------------------------------------------------------

const unites = (eleve: Eleve, ref: Referentiel): Plage[] => {
  const { bornesSourate } = infos(ref);
  const dernier = ref.ayahs.length - 1;
  if (eleve.mode === "sourate") {
    const s0 = ref.ayahs[eleve.debut].sourate;
    const nums = [...bornesSourate.keys()].sort((a, b) => a - b);
    const ordre = eleve.sens === "avant" ? nums.filter((x) => x >= s0) : nums.filter((x) => x <= s0).reverse();
    return ordre.map((x) => ({ ...bornesSourate.get(x)! }));
  }
  if (eleve.mode === "page") {
    const p0 = ref.ayahs[eleve.debut].page;
    const res: Plage[] = [];
    ref.ayahs.forEach((a, i) => {
      if (a.page < p0) return;
      const der = res[res.length - 1];
      if (der && ref.ayahs[der.a].page === a.page) der.a = i;
      else res.push({ de: i, a: i });
    });
    return res;
  }
  if (eleve.mode === "quart") {
    const q = ref.quartDebuts;
    const res: Plage[] = q.map((de, k) => ({ de, a: k + 1 < q.length ? q[k + 1] - 1 : dernier }));
    return res.filter((u) => u.a >= eleve.debut);
  }
  return [];
};

export const proposerPart = (etat: Etat, eleve: Eleve, ref: Referentiel): Plage | null => {
  verifierEleve(eleve);
  if (eleve.mode === "libre") return null;
  const deja = couverts(etat.morceaux);
  const liste = unites(eleve, ref);
  for (let k = 0; k < liste.length; k++) {
    const u = liste[k];
    let de = -1;
    for (let i = Math.max(u.de, eleve.sens === "avant" ? eleve.debut : u.de); i <= u.a; i++) {
      if (!deja.has(i)) {
        de = i;
        break;
      }
    }
    if (de < 0) continue;
    let a = de;
    while (a + 1 <= u.a && !deja.has(a + 1)) a++;
    const part: Plage = { de, a };
    let pris = 1;
    for (let j = k + 1; j < liste.length && pris < eleve.partsParSemaine; j++) {
      const v = liste[j];
      let libre = true;
      for (let i = v.de; i <= v.a; i++) if (deja.has(i)) { libre = false; break; }
      const contigu = v.de === part.a + 1 || v.a === part.de - 1;
      if (!libre || !contigu) break;
      part.de = Math.min(part.de, v.de);
      part.a = Math.max(part.a, v.a);
      pris++;
    }
    return part;
  }
  return null;
};

// ---------------------------------------------------------------------------
// Préparer et appliquer un samedi
// ---------------------------------------------------------------------------

export const etatInitial = (eleve: Eleve): Etat => ({
  morceaux: eleve.acquisInitial.map((p, k) => ({
    id: `init-${k + 1}`,
    plage: { ...p },
    statut: "acquis",
    etape: 2,
    prochainTest: null,
  })),
  rattrapages: [],
  curseurTour: null,
  toursFaits: 0,
});

export const preparerSeance = (etat: Etat, eleve: Eleve, ref: Referentiel, samedi: string): Brouillon => {
  verifierEleve(eleve);
  const dus: (ItemConsolidation & { date: string; rang: number })[] = [];
  for (const m of etat.morceaux) {
    if (m.statut === "consolidation" && m.prochainTest !== null && m.prochainTest <= samedi) {
      dus.push({ type: "morceau", id: m.id, plages: [{ ...m.plage }], date: m.prochainTest, rang: 1 });
    }
  }
  for (const r of etat.rattrapages) {
    if (r.prochainTest <= samedi) dus.push({ type: "rattrapage", id: r.id, plages: r.plages.map((p) => ({ ...p })), date: r.prochainTest, rang: 0 });
  }
  dus.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.rang - y.rang || (x.id < y.id ? -1 : 1)));
  return {
    samedi,
    part: proposerPart(etat, eleve, ref),
    consolidation: dus.slice(0, eleve.maxConsolidation).map(({ type, id, plages }) => ({ type, id, plages })),
    tour: construireTour(etat, eleve, ref),
  };
};

const cloner = (etat: Etat): Etat => ({
  morceaux: etat.morceaux.map((m) => ({ ...m, plage: { ...m.plage } })),
  rattrapages: etat.rattrapages.map((r) => ({ ...r, plages: r.plages.map((p) => ({ ...p })) })),
  curseurTour: etat.curseurTour,
  toursFaits: etat.toursFaits,
});

export const appliquerSeance = (etat: Etat, brouillon: Brouillon, saisie: Saisie | null): Etat => {
  const res = cloner(etat);
  if (!saisie || saisie.absent) return res;
  const samedi = brouillon.samedi;

  for (const item of brouillon.consolidation) {
    const ok = saisie.consolidation[item.id];
    if (ok === null || ok === undefined) continue;
    if (item.type === "morceau") {
      const m = res.morceaux.find((x) => x.id === item.id);
      if (!m || m.statut !== "consolidation") continue;
      if (ok && m.etape === 1) {
        m.etape = 2;
        m.prochainTest = ajouterSemaines(samedi, 2);
      } else if (ok) {
        m.statut = "acquis";
        m.prochainTest = null;
      } else {
        m.etape = 1;
        m.prochainTest = ajouterSemaines(samedi, 1);
      }
    } else {
      const k = res.rattrapages.findIndex((x) => x.id === item.id);
      if (k < 0) continue;
      if (ok) res.rattrapages.splice(k, 1);
      else res.rattrapages[k].prochainTest = ajouterSemaines(samedi, 1);
    }
  }

  if (brouillon.tour && saisie.tour !== null) {
    if (saisie.tour === false) {
      res.rattrapages.push({ id: `r-${samedi}`, plages: brouillon.tour.plages.map((p) => ({ ...p })), prochainTest: ajouterSemaines(samedi, 1) });
    }
    if (brouillon.tour.finDeTour) {
      res.curseurTour = null;
      res.toursFaits += 1;
    } else {
      res.curseurTour = brouillon.tour.curseurApres;
    }
  }

  if (saisie.part) {
    const { plage, resultat, atteint } = saisie.part;
    let fin: number | null = null;
    if (resultat === "valide") fin = plage.a;
    if (resultat === "partiel" && atteint !== null && atteint >= plage.de) fin = Math.min(atteint, plage.a);
    if (fin !== null) {
      res.morceaux.push({ id: `m-${samedi}`, plage: { de: plage.de, a: fin }, statut: "consolidation", etape: 1, prochainTest: ajouterSemaines(samedi, 1) });
    }
  }
  return res;
};

const signature = (b: Brouillon) =>
  JSON.stringify({ c: b.consolidation.map((x) => x.id), t: b.tour ? b.tour.plages : null });

/**
 * Rejoue les samedis saisis dans l'ordre. Les brouillons stockés font foi.
 * `avertissements` liste les samedis dont le brouillon stocké ne correspond plus
 * (révisions proposées) à ce que l'état recalculé donnerait : à revoir par le prof.
 */
export const rejouer = (eleve: Eleve, ref: Referentiel, seances: Seance[]): { etat: Etat; avertissements: string[] } => {
  verifierEleve(eleve);
  let etat = etatInitial(eleve);
  const avertissements: string[] = [];
  const ordre = seances.filter((s) => s.saisie !== null).sort((x, y) => (x.brouillon.samedi < y.brouillon.samedi ? -1 : 1));
  for (const s of ordre) {
    const frais = preparerSeance(etat, eleve, ref, s.brouillon.samedi);
    if (!s.saisie!.absent && signature(frais) !== signature(s.brouillon)) avertissements.push(s.brouillon.samedi);
    etat = appliquerSeance(etat, s.brouillon, s.saisie);
  }
  return { etat, avertissements };
};

// ---------------------------------------------------------------------------
// Libellés et message pour l'élève
// ---------------------------------------------------------------------------

export const libellePlage = (p: Plage, ref: Referentiel, nom: (sourate: number) => string): string => {
  const { bornesSourate } = infos(ref);
  const a = ref.ayahs[p.de];
  const b = ref.ayahs[p.a];
  if (a.sourate === b.sourate) {
    const bornes = bornesSourate.get(a.sourate)!;
    if (bornes.de === p.de && bornes.a === p.a) return nom(a.sourate);
    return `${nom(a.sourate)} ${a.verset}–${b.verset}`;
  }
  return `${nom(a.sourate)} ${a.verset} → ${nom(b.sourate)} ${b.verset}`;
};

export const messageEleve = (
  prenom: string,
  prochain: Brouillon,
  ref: Referentiel,
  nom: (sourate: number) => string
): string => {
  const lignes = [`Assalamou alaykoum ${prenom}, pour samedi ${prochain.samedi.split("-").reverse().join("/")} :`];
  if (prochain.part) lignes.push(`• À apprendre : ${libellePlage(prochain.part, ref, nom)}`);
  if (prochain.consolidation.length) {
    lignes.push(`• À consolider : ${prochain.consolidation.flatMap((c) => c.plages).map((p) => libellePlage(p, ref, nom)).join(", ")}`);
  }
  if (prochain.tour) {
    lignes.push(
      `• Révision (tour ${prochain.tour.numero}, semaine ${prochain.tour.semaine}/${prochain.tour.nbSemaines}) : ${prochain.tour.plages.map((p) => libellePlage(p, ref, nom)).join(", ")}`
    );
  }
  lignes.push("Qu'Allah te facilite.");
  return lignes.join("\n");
};
