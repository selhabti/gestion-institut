// =============================================================================
// Fichier : tests/tour.recette.test.mjs
// Rôle    : Tests de recette du suivi de mémorisation V3 (parts flexibles,
//           consolidation, tour de révision permanent, rattrapages).
//           Ils traduisent les règles validées par le professeur et ne doivent
//           PAS être modifiés : c'est le code qui s'adapte aux tests.
// Auteur  : Saïd
// Date    : 2026-11-29
// Usage   : node --test tests/tour.recette.test.mjs
// =============================================================================

import test from "node:test";
import assert from "node:assert/strict";

import {
  ajouterSemaines,
  portionCible,
  proposerPart,
  preparerSeance,
  appliquerSeance,
  etatInitial,
  rejouer,
  quantites,
  sequenceTour,
  messageEleve,
} from "../src/features/memo/tour.ts";

// ---------------------------------------------------------------------------
// Référentiels fictifs : 10 versets par page, un quart tous les 25 versets
// ---------------------------------------------------------------------------

const faireRef = (longueurs) => {
  const ayahs = [];
  longueurs.forEach((n, k) => {
    for (let v = 1; v <= n; v++) ayahs.push({ sourate: k + 1, verset: v, page: Math.floor(ayahs.length / 10) + 1 });
  });
  const quartDebuts = [];
  for (let i = 0; i < ayahs.length; i += 25) quartDebuts.push(i);
  return { ayahs, quartDebuts };
};

const debutSourate = (ref, s) => ref.ayahs.findIndex((a) => a.sourate === s);
const finSourate = (ref, s) => ref.ayahs.length - 1 - [...ref.ayahs].reverse().findIndex((a) => a.sourate === s);
const sourate = (ref, s) => ({ de: debutSourate(ref, s), a: finSourate(ref, s) });

const eleve = (over = {}) => ({
  sens: "avant",
  mode: "page",
  debut: 0,
  partsParSemaine: 1,
  dureeTour: 6,
  plafondPages: 30,
  maxConsolidation: 3,
  acquisInitial: [],
  ...over,
});

const S0 = "2027-01-02";
const samedi = (n) => ajouterSemaines(S0, n);

const saisie = (over = {}) => ({ absent: false, part: null, consolidation: {}, tour: null, ...over });

/** Prépare puis applique un samedi ; `choix(brouillon)` renvoie la saisie. */
const jouer = (etat, e, ref, n, choix) => {
  const b = preparerSeance(etat, e, ref, samedi(n));
  const s = choix(b);
  return { b, s, etat: appliquerSeance(etat, b, s) };
};

const tousOk = (b) => Object.fromEntries(b.consolidation.map((c) => [c.id, true]));
const versets = (plages) => plages.flatMap((p) => Array.from({ length: p.a - p.de + 1 }, (_, k) => p.de + k));

// ---------------------------------------------------------------------------
// T1. L'élève qui apprend une page par semaine (tableau de l'explication)
// ---------------------------------------------------------------------------

test("T1 une page par semaine : parts, consolidation à 1 puis 2 semaines, entrée dans le tour", () => {
  const ref = faireRef([7, 293]);
  const e = eleve({ mode: "page", acquisInitial: [{ de: 0, a: 29 }] }); // pages 1 à 3 déjà sues
  let etat = etatInitial(e);
  const page = (p) => ({ de: (p - 1) * 10, a: p * 10 - 1 });

  // Samedi 1 : page 4 validée
  let r = jouer(etat, e, ref, 0, (b) => {
    assert.deepEqual(b.part, page(4));
    assert.equal(b.consolidation.length, 0);
    return saisie({ part: { plage: b.part, resultat: "valide", atteint: null }, tour: true });
  });
  etat = r.etat;

  // Samedi 2 : page 5 validée, test de la page 4 réussi
  r = jouer(etat, e, ref, 1, (b) => {
    assert.deepEqual(b.part, page(5));
    assert.deepEqual(b.consolidation.map((c) => c.plages), [[page(4)]]);
    return saisie({ part: { plage: b.part, resultat: "valide", atteint: null }, consolidation: tousOk(b), tour: true });
  });
  etat = r.etat;

  // Samedi 3 : page 6 à refaire, test de la page 5 raté (la page 4 n'est pas due : étape 2 à +2 semaines)
  r = jouer(etat, e, ref, 2, (b) => {
    assert.deepEqual(b.part, page(6));
    assert.deepEqual(b.consolidation.map((c) => c.plages), [[page(5)]]);
    return saisie({ part: { plage: b.part, resultat: "refaire", atteint: null }, consolidation: { [b.consolidation[0].id]: false }, tour: true });
  });
  etat = r.etat;

  // Samedi 4 : page 6 reproposée ; pages 4 et 5 testées, réussies
  r = jouer(etat, e, ref, 3, (b) => {
    assert.deepEqual(b.part, page(6), "la page à refaire est reproposée");
    assert.deepEqual(b.consolidation.map((c) => c.plages[0]).sort((x, y) => x.de - y.de), [page(4), page(5)]);
    return saisie({ part: { plage: b.part, resultat: "valide", atteint: null }, consolidation: tousOk(b), tour: true });
  });
  etat = r.etat;

  const p4 = etat.morceaux.find((m) => m.plage.de === page(4).de);
  const p5 = etat.morceaux.find((m) => m.plage.de === page(5).de);
  assert.equal(p4.statut, "acquis", "page 4 : deux tests réussis, elle rejoint le tour");
  assert.equal(p5.statut, "consolidation");
  assert.equal(p5.etape, 2);
  assert.equal(p5.prochainTest, samedi(5));
  assert.ok(sequenceTour(etat, e, ref).includes(page(4).de), "page 4 dans le tour");
  assert.ok(!sequenceTour(etat, e, ref).includes(page(6).de), "page 6, toute nouvelle, pas encore dans le tour");
  assert.equal(quantites(etat, ref).totalPages, 6);
});

// ---------------------------------------------------------------------------
// T2. Courtes sourates en remontant, cadence irrégulière
// ---------------------------------------------------------------------------

test("T2 remontée des courtes sourates : ordre 9, 8, 7…, semaines sans nouveau sans effet", () => {
  const ref = faireRef([7, 50, 40, 8, 6, 5, 4, 3, 5]);
  const e = eleve({ sens: "remontee", mode: "sourate", debut: debutSourate(ref, 9) });
  let etat = etatInitial(e);
  const proposees = [];
  const plan = ["valide", "passe", "passe", "valide", "valide", "refaire", "valide"];
  plan.forEach((res, n) => {
    const r = jouer(etat, e, ref, n, (b) => {
      proposees.push(ref.ayahs[b.part.de].sourate);
      assert.deepEqual(b.part, sourate(ref, ref.ayahs[b.part.de].sourate), "une sourate entière est proposée");
      return saisie({ part: { plage: b.part, resultat: res, atteint: null }, consolidation: tousOk(b), tour: true });
    });
    etat = r.etat;
  });
  assert.deepEqual(proposees, [9, 8, 8, 8, 7, 6, 6]);
  assert.equal(etat.morceaux.length, 4);
});

test("T2b remontée avec 2 sourates par semaine : une seule plage contiguë", () => {
  const ref = faireRef([7, 50, 40, 8, 6, 5, 4, 3, 5]);
  const e = eleve({ sens: "remontee", mode: "sourate", debut: debutSourate(ref, 9), partsParSemaine: 2 });
  const p = proposerPart(etatInitial(e), e, ref);
  assert.deepEqual(p, { de: debutSourate(ref, 8), a: finSourate(ref, 9) });
});

test("T2c en remontée, une portion de tour ne coupe jamais une courte sourate", () => {
  const ref = faireRef([7, 50, 40, 8, 6, 5, 4, 3, 5]);
  const acquis = [3, 4, 5, 6, 7, 8, 9].map((s) => sourate(ref, s));
  const e = eleve({ sens: "remontee", mode: "sourate", debut: debutSourate(ref, 2), acquisInitial: acquis });
  let etat = etatInitial(e);
  const vus = [];
  for (let n = 0; n < 8; n++) {
    const r = jouer(etat, e, ref, n, (b) => {
      const fin = ref.ayahs[b.tour.plages.at(-1).a];
      const courte = ref.ayahs.filter((a) => a.sourate === fin.sourate).length < 10;
      if (courte) assert.equal(fin.verset, ref.ayahs[finSourate(ref, fin.sourate)].verset, `samedi ${n + 1} : sourate ${fin.sourate} coupée`);
      vus.push(ref.ayahs[b.tour.plages[0].de].sourate);
      return saisie({ tour: true });
    });
    etat = r.etat;
  }
  assert.equal(vus[0], 9, "le tour commence là où l'élève a commencé (An-Nas fictif)");
  assert.ok(etat.toursFaits >= 1);
});

// ---------------------------------------------------------------------------
// T3. Le tableau des portions (exemple du professeur)
// ---------------------------------------------------------------------------

test("T3 portion hebdomadaire = acquis / 6, arrondie au quart de hizb, plafonnée à 3 hizb", () => {
  const e = eleve();
  assert.equal(portionCible(10, e), 2.5, "1 hizb → 1/4 de hizb");
  assert.equal(portionCible(30, e), 5, "3 hizb → 1/2 hizb");
  assert.equal(portionCible(60, e), 10, "6 hizb → 1 hizb");
  assert.equal(portionCible(120, e), 20, "12 hizb → 2 hizb");
  assert.equal(portionCible(300, e), 30, "30 hizb → plafond 3 hizb");
  assert.equal(portionCible(0, e), 0);
  assert.equal(portionCible(1, e), 2.5, "très petit acquis : au moins un quart");
});

// ---------------------------------------------------------------------------
// T4. Un tour complet couvre tout l'acquis, sans trou, en 6 semaines
// ---------------------------------------------------------------------------

test("T4 3 hizb acquis : 6 portions d'1/2 hizb, puis le tour recommence", () => {
  const ref = faireRef(Array(30).fill(100));
  const e = eleve({ mode: "libre", acquisInitial: [{ de: 0, a: 299 }] });
  let etat = etatInitial(e);
  for (let n = 0; n < 6; n++) {
    const r = jouer(etat, e, ref, n, (b) => {
      assert.deepEqual(b.tour.plages, [{ de: 50 * n, a: 50 * n + 49 }], `semaine ${n + 1}`);
      assert.equal(b.tour.pages, 5);
      assert.equal(b.tour.semaine, n + 1);
      assert.equal(b.tour.nbSemaines, 6);
      assert.equal(b.tour.numero, 1);
      assert.equal(b.tour.finDeTour, n === 5);
      return saisie({ tour: true });
    });
    etat = r.etat;
  }
  assert.equal(etat.toursFaits, 1);
  const b7 = preparerSeance(etat, e, ref, samedi(6));
  assert.deepEqual(b7.tour.plages, [{ de: 0, a: 49 }]);
  assert.equal(b7.tour.numero, 2);
});

// ---------------------------------------------------------------------------
// T5. Passage raté : rattrapage la semaine suivante, le tour continue
// ---------------------------------------------------------------------------

test("T5 tour raté : rattrapage à +1 semaine, réussi = retiré, raté = encore la semaine suivante", () => {
  const ref = faireRef(Array(30).fill(100));
  const e = eleve({ mode: "libre", acquisInitial: [{ de: 0, a: 299 }] });
  let etat = etatInitial(e);
  etat = jouer(etat, e, ref, 0, () => saisie({ tour: false })).etat;
  assert.equal(etat.rattrapages.length, 1);

  let r = jouer(etat, e, ref, 1, (b) => {
    assert.deepEqual(b.tour.plages, [{ de: 50, a: 99 }], "le tour a continué");
    assert.deepEqual(b.consolidation.map((c) => [c.type, c.plages]), [["rattrapage", [{ de: 0, a: 49 }]]]);
    return saisie({ tour: true, consolidation: { [b.consolidation[0].id]: false } });
  });
  etat = r.etat;
  assert.equal(etat.rattrapages[0].prochainTest, samedi(2));

  r = jouer(etat, e, ref, 2, (b) => saisie({ tour: true, consolidation: tousOk(b) }));
  assert.equal(r.etat.rattrapages.length, 0);
});

// ---------------------------------------------------------------------------
// T6. Absent : rien ne bouge, tout reste dû
// ---------------------------------------------------------------------------

test("T6 absent : état inchangé, les tests dus restent proposés le samedi suivant", () => {
  const ref = faireRef([7, 293]);
  const e = eleve({ acquisInitial: [{ de: 0, a: 29 }] });
  let etat = etatInitial(e);
  etat = jouer(etat, e, ref, 0, (b) => saisie({ part: { plage: b.part, resultat: "valide", atteint: null }, tour: true })).etat;
  const avant = JSON.stringify(etat);
  const r = jouer(etat, e, ref, 1, (b) => {
    assert.equal(b.consolidation.length, 1);
    return saisie({ absent: true, part: { plage: b.part, resultat: "valide", atteint: null }, consolidation: tousOk(b), tour: true });
  });
  assert.equal(JSON.stringify(r.etat), avant);
  const b3 = preparerSeance(r.etat, e, ref, samedi(2));
  assert.equal(b3.consolidation.length, 1, "le test en retard est toujours proposé");
  assert.deepEqual(b3.tour.plages, r.b.tour.plages, "la portion de tour n'a pas avancé");
});

// ---------------------------------------------------------------------------
// T7. Limite de tests par samedi : les plus en retard d'abord
// ---------------------------------------------------------------------------

test("T7 au plus 3 tests de consolidation, du plus ancien au plus récent", () => {
  const ref = faireRef([7, 293]);
  const e = eleve({ maxConsolidation: 3 });
  let etat = etatInitial(e);
  for (let n = 0; n < 5; n++) {
    etat = jouer(etat, e, ref, n, (b) => saisie({ absent: false, part: { plage: b.part, resultat: "valide", atteint: null } })).etat;
  }
  // 5 pages apprises, aucun test saisi : les 4 premières sont dues au samedi 6
  const b = preparerSeance(etat, e, ref, samedi(5));
  assert.equal(b.consolidation.length, 3);
  assert.deepEqual(b.consolidation.map((c) => c.id), [`m-${samedi(0)}`, `m-${samedi(1)}`, `m-${samedi(2)}`]);
});

// ---------------------------------------------------------------------------
// T8. Partiel : seule la partie récitée est acquise, le reste est reproposé
// ---------------------------------------------------------------------------

test("T8 partiel : la suite de la page est reproposée", () => {
  const ref = faireRef([7, 293]);
  const e = eleve();
  let etat = etatInitial(e);
  etat = jouer(etat, e, ref, 0, (b) => saisie({ part: { plage: b.part, resultat: "partiel", atteint: 5 } })).etat;
  assert.deepEqual(etat.morceaux[0].plage, { de: 0, a: 5 });
  assert.deepEqual(proposerPart(etat, e, ref), { de: 6, a: 9 });
});

// ---------------------------------------------------------------------------
// T9. Rejeu et correction d'un samedi passé
// ---------------------------------------------------------------------------

test("T9 rejouer = déroulé incrémental ; une correction passée produit un avertissement", () => {
  const ref = faireRef(Array(30).fill(100));
  const e = eleve({ acquisInitial: [{ de: 0, a: 99 }], debut: 100 });
  let etat = etatInitial(e);
  const seances = [];
  const resultats = ["valide", "refaire", "valide", "partiel", "valide", "valide"];
  resultats.forEach((res, n) => {
    const r = jouer(etat, e, ref, n, (b) =>
      saisie({ part: { plage: b.part, resultat: res, atteint: res === "partiel" ? b.part.de + 3 : null }, consolidation: tousOk(b), tour: n % 3 !== 1 })
    );
    seances.push({ brouillon: r.b, saisie: r.s });
    etat = r.etat;
  });
  const rj = rejouer(e, ref, [...seances].reverse());
  assert.deepEqual(rj.etat, etat);
  assert.deepEqual(rj.avertissements, []);

  const corrigees = seances.map((s, k) => (k === 0 ? { ...s, saisie: { ...s.saisie, tour: false } } : s));
  assert.ok(rejouer(e, ref, corrigees).avertissements.length >= 1);
});

// ---------------------------------------------------------------------------
// T10. Invariants sur 200 scénarios aléatoires de 60 samedis
// ---------------------------------------------------------------------------

const prng = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test("T10 invariants : parts neuves, tour dans l'acquis consolidé, tour complet sans trou, rejeu fidèle", () => {
  const longueurs = [7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6];
  const ref = faireRef(longueurs);
  const modes = ["page", "sourate", "quart", "libre"];
  for (let sc = 0; sc < 200; sc++) {
    const rnd = prng(500 + sc);
    const remontee = rnd() < 0.3;
    const mode = remontee ? (rnd() < 0.8 ? "sourate" : "libre") : modes[Math.floor(rnd() * 4)];
    const debut = remontee ? debutSourate(ref, 114 - Math.floor(rnd() * 10)) : Math.floor(rnd() * 3000);
    const initFin = Math.floor(rnd() * 400);
    const e = eleve({
      sens: remontee ? "remontee" : "avant",
      mode,
      debut,
      partsParSemaine: 1 + Math.floor(rnd() * 2),
      dureeTour: 4 + Math.floor(rnd() * 5),
      plafondPages: 10 + Math.floor(rnd() * 30),
      acquisInitial: !remontee && debut > 0 && initFin > 0 ? [{ de: Math.max(0, debut - initFin), a: debut - 1 }] : [],
    });
    let etat = etatInitial(e);
    const seances = [];
    let debutTour = new Set(sequenceTour(etat, e, ref));
    let revises = new Set();

    for (let n = 0; n < 60; n++) {
      const b = preparerSeance(etat, e, ref, samedi(n));
      const ctx = `scénario ${sc}, samedi ${n + 1}`;
      const couverts = new Set(etat.morceaux.flatMap((m) => versets([m.plage])));
      if (b.part) {
        assert.ok(b.part.de <= b.part.a, `${ctx} : part bien formée`);
        for (const v of versets([b.part])) assert.ok(!couverts.has(v), `${ctx} : part déjà apprise`);
      }
      const consolide = new Set(sequenceTour(etat, e, ref));
      if (b.tour) {
        for (const v of versets(b.tour.plages)) assert.ok(consolide.has(v), `${ctx} : tour hors acquis consolidé`);
        assert.ok(b.tour.pages <= e.plafondPages * 1.25 + 1.01, `${ctx} : portion démesurée`);
        const seq = sequenceTour(etat, e, ref);
        const fin = b.tour.plages.at(-1).a;
        const suivant = seq[seq.indexOf(fin) + 1];
        const s = ref.ayahs[fin].sourate;
        if (suivant !== undefined && ref.ayahs[suivant].sourate === s && longueurs[s - 1] < 10) {
          assert.fail(`${ctx} : portion de tour coupant la courte sourate ${s}`);
        }
      } else {
        assert.equal(consolide.size, 0, `${ctx} : pas de tour alors que l'acquis existe`);
      }
      assert.ok(b.consolidation.length <= e.maxConsolidation, `${ctx} : trop de tests`);

      const absent = rnd() < 0.08;
      const r = rnd();
      const resultat = b.part ? (r < 0.6 ? "valide" : r < 0.75 ? "partiel" : r < 0.9 ? "refaire" : "passe") : null;
      const s = saisie({
        absent,
        part: b.part ? { plage: b.part, resultat, atteint: resultat === "partiel" ? b.part.de + Math.floor(rnd() * (b.part.a - b.part.de + 1)) : null } : null,
        consolidation: Object.fromEntries(b.consolidation.map((c) => [c.id, rnd() < 0.8])),
        tour: b.tour ? rnd() < 0.85 : null,
      });
      const suivant = appliquerSeance(etat, b, s);
      if (absent) assert.equal(JSON.stringify(suivant), JSON.stringify(etat), `${ctx} : absent a modifié l'état`);
      if (b.tour && !absent) {
        for (const v of versets(b.tour.plages)) revises.add(v);
        if (b.tour.finDeTour) {
          for (const v of debutTour) assert.ok(revises.has(v), `${ctx} : verset ${v} oublié pendant le tour`);
          revises = new Set();
          debutTour = new Set(sequenceTour(suivant, e, ref));
        }
      }
      seances.push({ brouillon: b, saisie: s });
      etat = suivant;
    }
    const rj = rejouer(e, ref, seances);
    assert.deepEqual(rj.etat, etat, `scénario ${sc} : rejeu différent`);
    assert.deepEqual(rj.avertissements, [], `scénario ${sc} : avertissement sur un parcours cohérent`);
  }
});

// ---------------------------------------------------------------------------
// T11. Réglages refusés, T12. message pour l'élève
// ---------------------------------------------------------------------------

test("T11 la remontée n'accepte que les modes sourate et libre", () => {
  const ref = faireRef([7, 293]);
  assert.throws(() => preparerSeance(etatInitial(eleve({ sens: "remontee", mode: "page" })), eleve({ sens: "remontee", mode: "page" }), ref, S0));
});

test("T12 message à envoyer à l'élève", () => {
  const ref = faireRef([7, 50, 40, 8, 6, 5, 4, 3, 5]);
  const noms = { 7: "Al-Fil", 8: "Quraysh", 9: "Al-Ma'un", 3: "Al-Imran" };
  const nom = (s) => noms[s] ?? `Sourate ${s}`;
  const b = {
    samedi: "2027-01-09",
    part: sourate(ref, 7),
    consolidation: [{ type: "morceau", id: "m-x", plages: [sourate(ref, 8)] }],
    tour: { plages: [{ de: debutSourate(ref, 3), a: debutSourate(ref, 3) + 9 }], pages: 1, curseurApres: null, finDeTour: false, numero: 2, semaine: 3, nbSemaines: 6 },
  };
  assert.equal(
    messageEleve("Amine", b, ref, nom),
    [
      "Assalamou alaykoum Amine, pour samedi 09/01/2027 :",
      "• À apprendre : Al-Fil",
      "• À consolider : Quraysh",
      "• Révision (tour 2, semaine 3/6) : Al-Imran 1–10",
      "Qu'Allah te facilite.",
    ].join("\n")
  );
});
