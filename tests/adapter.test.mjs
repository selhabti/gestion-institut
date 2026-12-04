// =============================================================================
// Fichier : tests/adapter.test.mjs
// Rôle    : Vérifie l'adaptateur V3 sans base de données :
//           - construction du référentiel Hafs et conversions s:v <-> index ;
//           - conversion suivi_eleves / seances_suivi <-> types de tour.ts ;
//           - cache du référentiel ;
//           - garde-fou Warsh (aucune source Warsh appelée).
// =============================================================================

import test from "node:test";
import assert from "node:assert/strict";

import {
  chargerReferentiel,
  construireReferentiel,
  eleveDepuisLigne,
  estSamedi,
  indexDepuisSourateVerset,
  ligneDepuisEleve,
  ligneDepuisSeance,
  normaliserPlages,
  normaliserRiwaya,
  seanceDepuisLigne,
  sourateVersetDepuisIndex,
  WARSH_MESSAGE,
  WarshIndisponibleError,
} from "../src/features/memo/adapter.ts";

const ayahs = [
  { sourate: 2, verset: 1, page: 2 },
  { sourate: 1, verset: 2, page: 1 },
  { sourate: 1, verset: 1, page: 1 },
  { sourate: 2, verset: 2, page: 2 },
];

const rubs = [
  { start_surah: 1, start_ayah: 1 },
  { start_surah: 1, start_ayah: 2 },
  { start_surah: 2, start_ayah: 1 },
];

test("construireReferentiel trie les versets et calcule les débuts de quart", () => {
  const ref = construireReferentiel(ayahs, rubs);

  assert.deepEqual(
    ref.ayahs.map((ayah) => `${ayah.sourate}:${ayah.verset}`),
    ["1:1", "1:2", "2:1", "2:2"]
  );
  assert.deepEqual(ref.quartDebuts, [0, 1, 2]);
});

test("conversions s:v <-> index", () => {
  const ref = construireReferentiel(ayahs, rubs);

  assert.equal(indexDepuisSourateVerset(ref, 2, 2), 3);
  assert.deepEqual(sourateVersetDepuisIndex(ref, 1), {
    sourate: 1,
    verset: 2,
  });
  assert.throws(() => indexDepuisSourateVerset(ref, 9, 1));
  assert.throws(() => sourateVersetDepuisIndex(ref, 99));
});

test("suivi_eleves -> Eleve -> suivi_eleves", () => {
  const ref = construireReferentiel(ayahs, rubs);
  const row = {
    eleve_id: "eleve-1",
    riwaya: "hafs",
    sens: "avant",
    mode: "page",
    debut_sourate: 1,
    debut_verset: 2,
    parts_par_semaine: 2,
    duree_tour: 8,
    plafond_pages: "30",
    max_consolidation: 2,
    acquis_initial: [{ de: 0, a: 1 }],
  };

  const eleve = eleveDepuisLigne(row, ref);
  assert.deepEqual(eleve, {
    sens: "avant",
    mode: "page",
    debut: 1,
    partsParSemaine: 2,
    dureeTour: 8,
    plafondPages: 30,
    maxConsolidation: 2,
    acquisInitial: [{ de: 0, a: 1 }],
  });

  const retour = ligneDepuisEleve("eleve-1", "hafs", eleve, ref);
  assert.equal(retour.eleve_id, "eleve-1");
  assert.equal(retour.debut_sourate, 1);
  assert.equal(retour.debut_verset, 2);
  assert.deepEqual(retour.acquis_initial, [{ de: 0, a: 1 }]);
});

test("seances_suivi -> Seance -> seances_suivi", () => {
  const brouillon = {
    samedi: "2027-01-02",
    part: { de: 0, a: 1 },
    consolidation: [],
    tour: null,
  };
  const saisie = {
    absent: false,
    part: null,
    consolidation: {},
    tour: null,
  };
  const row = ligneDepuisSeance(
    "eleve-1",
    { brouillon, saisie },
    4,
    "bon travail"
  );

  assert.equal(row.samedi, "2027-01-02");
  assert.deepEqual(row.brouillon, brouillon);
  assert.equal(row.note, 4);
  assert.equal(row.commentaire, "bon travail");

  assert.deepEqual(seanceDepuisLigne(row), {
    brouillon,
    saisie,
    note: 4,
    commentaire: "bon travail",
  });
});

test("normalisation des plages et des riwayas", () => {
  assert.deepEqual(normaliserPlages(null), []);
  assert.deepEqual(
    normaliserPlages([
      { de: 3, a: 4 },
      { de: 0, a: 1 },
    ]),
    [
      { de: 0, a: 1 },
      { de: 3, a: 4 },
    ]
  );
  assert.throws(() => normaliserPlages([{ de: 2, a: 1 }]));
  assert.equal(normaliserRiwaya("Warsh"), "warsh");
  assert.equal(normaliserRiwaya(null), "hafs");
  assert.throws(() => normaliserRiwaya("inconnue"));
});

test("estSamedi n'accepte qu'une date de samedi", () => {
  assert.equal(estSamedi("2027-01-02"), true);
  assert.equal(estSamedi("2027-01-03"), false);
  assert.equal(estSamedi("2027-13-02"), false);
  assert.equal(estSamedi("n'importe quoi"), false);
});

test("chargerReferentiel met le référentiel Hafs en cache", async () => {
  let appels = 0;
  const source = {
    chargerAyahs: async () => {
      appels += 1;
      return ayahs;
    },
    chargerRubsHafs: async () => rubs,
  };

  const [premier, second] = await Promise.all([
    chargerReferentiel("hafs", source),
    chargerReferentiel("hafs", source),
  ]);

  assert.equal(appels, 1);
  assert.equal(premier, second);
  assert.deepEqual(premier.quartDebuts, [0, 1, 2]);
});

test("Warsh est bloqué avant tout appel de source", async () => {
  let appels = 0;
  const source = {
    chargerAyahs: async () => {
      appels += 1;
      return ayahs;
    },
    chargerRubsHafs: async () => {
      appels += 1;
      return rubs;
    },
  };

  assert.throws(
    () => chargerReferentiel("warsh", source),
    (error) =>
      error instanceof WarshIndisponibleError &&
      error.code === "WARSH_INDISPONIBLE" &&
      error.message === WARSH_MESSAGE
  );
  assert.equal(appels, 0);
});
