// =============================================================================
// Fichier : scripts/import-warsh-ayahs.mjs
// Rôle    : Importer les métadonnées Warsh (sourate, verset, page, juz) dans
//           `quran_warsh_ayahs` et les compteurs dans `quran_warsh_surahs`.
//           Le texte arabe du fichier source n'est JAMAIS importé.
//
// Sécurité :
//   - refuse toute branche autre que l'e2e (`br-small-fire-zafvduau`) ;
//   - vérifie que l'URL PG pointe vers l'endpoint e2e ;
//   - valide tout avant d'écrire ; APPLY=1 pour écrire.
//
// Usage :
//   PGURL="postgresql://..." APPLY=0 node scripts/import-warsh-ayahs.mjs
//   PGURL="postgresql://..." APPLY=1 node scripts/import-warsh-ayahs.mjs
//
// Le script est idempotent : dans une transaction, il remplace le contenu
// Warsh par celui du fichier source (sans toucher aux eighths existants).
// =============================================================================

import { createHash, randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const { Client } = require("pg");

const ROOT = process.cwd();
const SOURCE_PATH = resolve(ROOT, "quran-data/warsh_kfgqpc_v2-1.json");
const VALIDATION_PATH = resolve(ROOT, "quran-data/warsh-validation.json");
const CORRECTIONS_PATH = resolve(ROOT, "quran-data/warsh-reperes-corrections.sql");
const EIGHTHS_CORRECTIONS_PATH = resolve(
  ROOT,
  "quran-data/warsh-eighths-corrections.sql"
);
const REPORT_PATH = resolve(ROOT, "quran-data/warsh-import-report.json");
const ENV_E2E_PATH = resolve(ROOT, ".env.e2e");

const EXPECTED_SHA256 =
  "c6017e688cc599d88f6fdb1a19cafc9c51d024b3530955f1a878f17d26b9bcbc";
const EXPECTED_COMMIT = "0e78f3e656a3d98bd3733be6345ace9ac82fd39d";
const E2E_BRANCH = "br-small-fire-zafvduau";
const E2E_ENDPOINT = "ep-raspy-glade-za2978a3";
const APPLY = process.env.APPLY === "1";

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

const lireEnv = (path) => {
  const env = {};
  try {
    for (const ligne of readFileSync(path, "utf8").split(/\r?\n/)) {
      const t = ligne.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i <= 0) continue;
      env[t.slice(0, i).trim()] = t
        .slice(i + 1)
        .trim()
        .replace(/^['"]|['"]$/g, "");
    }
  } catch {
    // .env.e2e absent : le garde-fou ci-dessous le signale.
  }
  return env;
};

const envE2e = lireEnv(ENV_E2E_PATH);
const pgurl = (process.env.PGURL || process.env.E2E_DB_URL || "").trim();
const branche = (process.env.E2E_DB_BRANCH || envE2e.E2E_DB_BRANCH || "").trim();
const endpoint = (
  process.env.E2E_BRANCH_ENDPOINT ||
  envE2e.E2E_BRANCH_ENDPOINT ||
  ""
).trim();

if (branche !== E2E_BRANCH) {
  throw new Error(
    `Garde-fou : branche e2e attendue ${E2E_BRANCH}, reçue "${branche}". Import refusé.`
  );
}
if (!pgurl) {
  throw new Error("PGURL est requis (connexion e2e uniquement).");
}
if (endpoint && !pgurl.includes(endpoint)) {
  throw new Error(
    `Garde-fou : PGURL ne pointe pas vers l'endpoint e2e ${endpoint}. Import refusé.`
  );
}
if (pgurl.includes("br-dark-flower") || pgurl.includes("ep-silent-shape")) {
  throw new Error("Garde-fou : PGURL de production détectée. Import refusé.");
}

const sha256 = createHash("sha256").update(readFileSync(SOURCE_PATH)).digest("hex");
if (sha256 !== EXPECTED_SHA256) {
  throw new Error(
    `SHA-256 source inattendu : ${sha256} (attendu ${EXPECTED_SHA256}).`
  );
}

const source = readJson(SOURCE_PATH);
const validation = readJson(VALIDATION_PATH);
if (!Array.isArray(source)) throw new Error("Le fichier source doit être un tableau.");

const ecarts = [];
const ajouterEcart = (categorie, detail, donnees = null) => {
  ecarts.push({ categorie, detail, donnees });
};

// ---------------------------------------------------------------------------
// 1. Contrôles du fichier source
// ---------------------------------------------------------------------------

const rows = source.map((row) => {
  const pageTexte = String(row.page).trim();
  const [pageDebut, pageFin] = pageTexte.split("-").map(Number);
  return {
    id: Number(row.id),
    surah: Number(row.sura_no),
    ayah: Number(row.aya_no),
    page: pageDebut,
    page_end: Number.isFinite(pageFin) ? pageFin : pageDebut,
    juz: Number(row.jozz),
    line_start: Number(row.line_start),
    line_end: Number(row.line_end),
    name_ar: String(row.sura_name_ar ?? "").trim(),
    name_en: String(row.sura_name_en ?? "").trim(),
    text: row.aya_text,
  };
});

if (rows.length !== 6214) ajouterEcart("source", `6214 versets attendus, reçu ${rows.length}`);
if (validation.counts?.ayahs !== 6214) {
  ajouterEcart("validation", `validation.counts.ayahs=${validation.counts?.ayahs} au lieu de 6214`);
}
if (validation.counts?.surahs !== 114) {
  ajouterEcart("validation", `validation.counts.surahs=${validation.counts?.surahs} au lieu de 114`);
}
if (validation.counts?.pages !== 604) {
  ajouterEcart("validation", `validation.counts.pages=${validation.counts?.pages} au lieu de 604`);
}
if (validation.counts?.eighthBoundaries !== 480) {
  ajouterEcart(
    "validation",
    `validation.counts.eighthBoundaries=${validation.counts?.eighthBoundaries} au lieu de 480`
  );
}

const cle = (surah, ayah) => `${surah}:${ayah}`;
const parCle = new Map();
const ids = new Set();
const surahs = new Map();
const pages = new Set();
let precedent = null;
let idPrecedent = 0;
let pagePrecedente = 0;

for (const row of rows) {
  if (!Number.isInteger(row.id) || row.id < 1 || row.id > 6214) {
    ajouterEcart("source", `id invalide : ${row.id} (${row.surah}:${row.ayah})`);
  }
  if (ids.has(row.id)) ajouterEcart("source", `id dupliqué : ${row.id}`);
  ids.add(row.id);

  if (!Number.isInteger(row.surah) || row.surah < 1 || row.surah > 114) {
    ajouterEcart("source", `sourate invalide : ${row.surah} (id ${row.id})`);
  }
  if (!Number.isInteger(row.ayah) || row.ayah < 1) {
    ajouterEcart("source", `verset invalide : ${row.surah}:${row.ayah} (id ${row.id})`);
  }
  if (!Number.isInteger(row.page) || row.page < 1 || row.page > 604) {
    ajouterEcart("source", `page invalide : ${row.page} (${row.surah}:${row.ayah})`);
  }
  if (!Number.isInteger(row.juz) || row.juz < 1 || row.juz > 30) {
    ajouterEcart("source", `juz invalide : ${row.juz} (${row.surah}:${row.ayah})`);
  }

  const k = cle(row.surah, row.ayah);
  if (parCle.has(k)) ajouterEcart("source", `verset dupliqué : ${k}`);
  parCle.set(k, row);
  pages.add(row.page);

  if (precedent) {
    const ordre =
      row.surah > precedent.surah ||
      (row.surah === precedent.surah && row.ayah > precedent.ayah);
    if (!ordre) {
      ajouterEcart(
        "source",
        `ordre du mushaf non strictement croissant : ${precedent.surah}:${precedent.ayah} -> ${row.surah}:${row.ayah}`
      );
    }
  }
  if (row.page < pagePrecedente) {
    ajouterEcart(
      "source",
      `page décroissante : ${row.surah}:${row.ayah} page ${row.page} après ${pagePrecedente}`
    );
  }
  if (row.id < idPrecedent) {
    ajouterEcart(
      "source",
      `id non croissant : ${row.surah}:${row.ayah} id ${row.id} après ${idPrecedent}`
    );
  }
  precedent = row;
  idPrecedent = row.id;
  pagePrecedente = row.page;

  if (!surahs.has(row.surah)) surahs.set(row.surah, []);
  surahs.get(row.surah).push(row);
}

if (surahs.size !== 114) ajouterEcart("source", `114 sourates attendues, reçu ${surahs.size}`);
if (pages.size !== 604) ajouterEcart("source", `604 pages distinctes attendues, reçu ${pages.size}`);
const minPage = Math.min(...pages);
const maxPage = Math.max(...pages);
if (minPage !== 1 || maxPage !== 604) {
  ajouterEcart("source", `plage de pages ${minPage}..${maxPage} au lieu de 1..604`);
}

const repartition = [...surahs.entries()]
  .sort((a, b) => a[0] - b[0])
  .map(([number, liste]) => ({
    number,
    name_en: liste[0].name_en,
    name_ar: liste[0].name_ar,
    ayahs: liste.length,
    first: `${liste[0].surah}:${liste[0].ayah}`,
    last: `${liste[liste.length - 1].surah}:${liste[liste.length - 1].ayah}`,
    pages: [Math.min(...liste.map((r) => r.page)), Math.max(...liste.map((r) => r.page))],
    juz: [Math.min(...liste.map((r) => r.juz)), Math.max(...liste.map((r) => r.juz))],
    rows: liste,
  }));

const totalParSourate = repartition.reduce((acc, s) => acc + s.ayahs, 0);
if (totalParSourate !== 6214) {
  ajouterEcart("source", `somme des versets par sourate = ${totalParSourate}`);
}

// ---------------------------------------------------------------------------
// 2. Comparaison avec warsh-validation.json (données disponibles)
// ---------------------------------------------------------------------------

const validationComparaisons = [];
for (const sample of validation.surahSamples ?? []) {
  const attendu = repartition.find((s) => s.number === sample.surah);
  if (!attendu) {
    validationComparaisons.push({ type: "surah", surah: sample.surah, statut: "absent" });
    ajouterEcart("validation", `sourate ${sample.surah} absente du fichier`);
    continue;
  }
  const statut =
    attendu.ayahs === sample.ayahs &&
    attendu.first === sample.first &&
    attendu.last === sample.last &&
    attendu.pages[0] === sample.pages[0] &&
    attendu.pages[1] === sample.pages[1];
  validationComparaisons.push({
    type: "surah",
    surah: sample.surah,
    statut: statut ? "ok" : "ecart",
    source: { ayahs: attendu.ayahs, first: attendu.first, last: attendu.last, pages: attendu.pages },
    validation: { ayahs: sample.ayahs, first: sample.first, last: sample.last, pages: sample.pages },
  });
  if (!statut) ajouterEcart("validation", `sourate ${sample.surah} diffère de warsh-validation.json`);
}

for (const sample of validation.pageSamples ?? []) {
  const liste = rows.filter((r) => r.page === sample.page);
  const premier = liste[0];
  const dernier = liste[liste.length - 1];
  const statut =
    Boolean(premier && dernier) &&
    `${premier.surah}:${premier.ayah}` === sample.start &&
    `${dernier.surah}:${dernier.ayah}` === sample.end &&
    liste.length === sample.ayahs;
  validationComparaisons.push({
    type: "page",
    page: sample.page,
    statut: statut ? "ok" : "ecart",
    source: premier
      ? { start: `${premier.surah}:${premier.ayah}`, end: `${dernier.surah}:${dernier.ayah}`, ayahs: liste.length }
      : null,
    validation: { start: sample.start, end: sample.end, ayahs: sample.ayahs },
  });
  if (!statut) ajouterEcart("validation", `page ${sample.page} diffère de warsh-validation.json`);
}

const crossPage = validation.crossPage ?? [];
for (const sample of crossPage) {
  const row = rows.find((r) => r.id === sample.id);
  const ok = row && `${row.surah}:${row.ayah}` === sample.key && sample.page.startsWith(String(row.page));
  validationComparaisons.push({
    type: "crossPage",
    id: sample.id,
    statut: ok ? "ok" : "ecart",
    source: row ? { key: `${row.surah}:${row.ayah}`, page: row.page } : null,
    validation: { key: sample.key, page: sample.page },
  });
  if (!ok) ajouterEcart("validation", `crossPage id ${sample.id} diffère de warsh-validation.json`);
}

// ---------------------------------------------------------------------------
// 3. Comparaison des 480 débuts de huitième et des 30 repères interpolés V2
// ---------------------------------------------------------------------------

const client = new Client({
  connectionString: pgurl,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

const [{ rows: eighths }, { rows: reperesWarsh }] = await Promise.all([
  client.query(
    `select number, hizb, eighth_index, juz, start_id, start_surah, start_ayah,
            start_page, end_id, end_surah, end_ayah, end_page, source, marker
     from public.quran_warsh_eighths
     order by number`
  ),
  client.query(
    `select huitieme, sourate, verset, page, exact
     from public.reperes
     where riwaya = 'warsh' and sens = 'fatiha_vers_nas'
     order by huitieme`
  ),
]);

if (eighths.length !== 480) {
  ajouterEcart("eighths", `quran_warsh_eighths contient ${eighths.length} lignes au lieu de 480`);
}
if (reperesWarsh.length !== 481) {
  ajouterEcart("reperes", `reperes Warsh contient ${reperesWarsh.length} lignes au lieu de 481`);
}

const sourceParId = new Map(rows.map((r) => [r.id, r]));
const eighthsParNumero = new Map(eighths.map((e) => [Number(e.number), e]));
const eighthsParHizbEighth = new Map(
  eighths.map((e) => [`${e.hizb}:${e.eighth_index}`, e])
);
const eighthsEcarts = [];

for (const e of eighths) {
  const row = sourceParId.get(Number(e.start_id));
  if (!row) {
    eighthsEcarts.push({
      number: e.number,
      type: "verset_absent",
      attendu: `${e.start_surah}:${e.start_ayah}`,
      source: null,
    });
    continue;
  }
  const coordOk = row.surah === Number(e.start_surah) && row.ayah === Number(e.start_ayah);
  const pageOk = row.page === Number(e.start_page);
  if (!coordOk || !pageOk) {
    eighthsEcarts.push({
      number: e.number,
      type: "coordonnee",
      attendu: `${e.start_surah}:${e.start_ayah} p.${e.start_page}`,
      source: `${row.surah}:${row.ayah} p.${row.page}`,
    });
  }
}

for (const ecart of eighthsEcarts) {
  ajouterEcart(
    "eighths",
    `huitième ${ecart.number} (${ecart.type}) : base ${ecart.attendu}, source ${ecart.source ?? "absente"}`
  );
}

const validationEighths = [];
const eighthsCorrections = [];
const eighthsCorrectionsParNumero = new Map();
for (const hizb of validation.hizbSamples ?? []) {
  for (const borne of hizb.boundaries ?? []) {
    const e = eighthsParHizbEighth.get(`${borne.hizb}:${borne.eighth}`);
    const ok =
      e &&
      Number(e.start_surah) === Number(borne.key.split(":")[0]) &&
      Number(e.start_ayah) === Number(borne.key.split(":")[1]) &&
      Number(e.start_page) === Number(borne.page);
    validationEighths.push({
      hizb: borne.hizb,
      eighth: borne.eighth,
      key: borne.key,
      page: borne.page,
      statut: ok ? "ok" : "ecart",
      base: e ? `${e.start_surah}:${e.start_ayah} p.${e.start_page}` : "absente",
    });
    if (!ok) {
      ajouterEcart(
        "validation-eighths",
        `validation hizb ${borne.hizb} huitième ${borne.eighth} : ${borne.key} p.${borne.page}, base ${e ? `${e.start_surah}:${e.start_ayah} p.${e.start_page}` : "absente"}`
      );
      const sourceRow = parCle.get(borne.key);
      if (e && sourceRow) {
        eighthsCorrections.push(
          `update public.quran_warsh_eighths set start_id = ${sourceRow.id}, start_surah = ${sourceRow.surah}, start_ayah = ${sourceRow.ayah}, start_page = ${sourceRow.page}, juz = ${sourceRow.juz} where number = ${e.number};`
        );
        eighthsCorrectionsParNumero.set(Number(e.number), sourceRow);
      }
    }
  }
}

const eighthsVsReperes = [];
for (let h = 0; h < 480; h++) {
  const repere = reperesWarsh.find((r) => Number(r.huitieme) === h);
  const e = eighthsParNumero.get(h + 1);
  if (!repere || !e) {
    eighthsVsReperes.push({
      huitieme: h,
      number: h + 1,
      statut: "absent",
      repere: repere ? `${repere.sourate}:${repere.verset} p.${repere.page}` : null,
      base: e ? `${e.start_surah}:${e.start_ayah} p.${e.start_page}` : null,
    });
    ajouterEcart("eighths-v2", `huitième ${h + 1} : repère ou base absent`);
    continue;
  }
  const ok =
    Number(repere.sourate) === Number(e.start_surah) &&
    Number(repere.verset) === Number(e.start_ayah) &&
    Number(repere.page) === Number(e.start_page);
  if (!ok) {
    eighthsVsReperes.push({
      huitieme: h,
      number: h + 1,
      statut: "ecart",
      repere: `${repere.sourate}:${repere.verset} p.${repere.page}`,
      base: `${e.start_surah}:${e.start_ayah} p.${e.start_page}`,
    });
    ajouterEcart(
      "eighths-v2",
      `huitième ${h + 1} : base ${e.start_surah}:${e.start_ayah} p.${e.start_page}, repères V2 ${repere.sourate}:${repere.verset} p.${repere.page}`
    );
  }
}

const corrections = [];
const interpolated = [];
for (const repere of reperesWarsh.filter((r) => !r.exact)) {
  const huitieme = Number(repere.huitieme);
  const attendu = eighthsParNumero.get(huitieme + 1);
  if (!attendu) {
    interpolated.push({
      huitieme,
      base: `${repere.sourate}:${repere.verset} p.${repere.page}`,
      attendu: null,
      statut: "huitième attendu absent",
    });
    ajouterEcart("reperes", `repère interpolé ${huitieme} sans huitième ${huitieme + 1} en base`);
    continue;
  }
  const sourceRow = sourceParId.get(Number(attendu.start_id));
  const correctionSource = eighthsCorrectionsParNumero.get(huitieme + 1);
  const attenduCoord = `${attendu.start_surah}:${attendu.start_ayah}`;
  const baseCoord = `${repere.sourate}:${repere.verset}`;
  const pageOk = Number(repere.page) === Number(attendu.start_page);
  const coordOk = baseCoord === attenduCoord;
  const statut = correctionSource
    ? "ecart-validation"
    : coordOk && pageOk
    ? "ok"
    : "ecart";
  interpolated.push({
    huitieme,
    base: `${baseCoord} p.${repere.page}`,
    attendu: `${attenduCoord} p.${attendu.start_page}`,
    correction: correctionSource
      ? `${correctionSource.surah}:${correctionSource.ayah} p.${correctionSource.page}`
      : null,
    source: sourceRow ? `${sourceRow.surah}:${sourceRow.ayah} p.${sourceRow.page}` : null,
    statut,
  });
  if (!coordOk || !pageOk) {
    ajouterEcart(
      "reperes",
      `repère interpolé ${huitieme} : base ${baseCoord} p.${repere.page}, attendu ${attenduCoord} p.${attendu.start_page}`
    );
    corrections.push(
      `update public.reperes set sourate = ${attendu.start_surah}, verset = ${attendu.start_ayah}, page = ${attendu.start_page}, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = ${huitieme};`
    );
  } else if (correctionSource) {
    corrections.push(
      `update public.reperes set sourate = ${correctionSource.surah}, verset = ${correctionSource.ayah}, page = ${correctionSource.page}, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = ${huitieme};`
    );
  }
}

// ---------------------------------------------------------------------------
// 4. Cinq versets pour le contrôle manuel
// ---------------------------------------------------------------------------

const echantillons = [];
const deja = new Set();
while (echantillons.length < 5) {
  const index = randomInt(0, rows.length);
  if (deja.has(index)) continue;
  deja.add(index);
  const row = rows[index];
  echantillons.push({ key: `${row.surah}:${row.ayah}`, page: row.page });
}

// ---------------------------------------------------------------------------
// 5. Rapport / corrections / import
// ---------------------------------------------------------------------------

const rapport = {
  source: {
    path: "quran-data/warsh_kfgqpc_v2-1.json",
    commit: EXPECTED_COMMIT,
    sha256,
    bytes: readFileSync(SOURCE_PATH).length,
  },
  source_stats: {
    ayahs: rows.length,
    surahs: surahs.size,
    pages: pages.size,
    min_page: minPage,
    max_page: maxPage,
    first: `${rows[0].surah}:${rows[0].ayah}`,
    last: `${rows[rows.length - 1].surah}:${rows[rows.length - 1].ayah}`,
  },
  validation: {
    comparaisons: validationComparaisons,
    eighths: validationEighths,
    couverture: {
      surahSamples: validation.surahSamples?.length ?? 0,
      pageSamples: validation.pageSamples?.length ?? 0,
      crossPage: crossPage.length,
      hizbSamples: validation.hizbSamples?.length ?? 0,
      comparaison_par_sourate_complete: false,
      note:
        "warsh-validation.json ne contient que des échantillons de sourates/pages ; les totaux et tous les échantillons disponibles sont comparés.",
    },
  },
  eighths: {
    total: eighths.length,
    ecarts_source: eighthsEcarts,
    ecarts_validation: validationEighths.filter((e) => e.statut !== "ok"),
    ecarts_v2: eighthsVsReperes.filter((e) => e.statut !== "ok"),
    first: eighths[0],
    last: eighths[eighths.length - 1],
  },
  reperes_interpoles: interpolated,
  ecarts,
  corrections_sql: corrections,
  eighths_corrections_sql: eighthsCorrections,
  echantillons,
  importe: false,
};

writeFileSync(REPORT_PATH, `${JSON.stringify(rapport, null, 2)}\n`, "utf8");
if (corrections.length > 0) {
  writeFileSync(
    CORRECTIONS_PATH,
    `-- Corrections proposées pour les repères Warsh interpolés (e2e d'abord, jamais en prod sans accord).\nbegin;\n${corrections.join("\n")}\ncommit;\n`,
    "utf8"
  );
}
if (eighthsCorrections.length > 0) {
  writeFileSync(
    EIGHTHS_CORRECTIONS_PATH,
    `-- Corrections proposées pour les débuts de huitième Warsh (e2e d'abord, jamais en prod sans accord).\n-- Ne corrige que les bornes échantillonnées par warsh-validation.json.\nbegin;\n${eighthsCorrections.join("\n")}\ncommit;\n`,
    "utf8"
  );
}

console.log("=== SOURCE ===");
console.log(
  `versets=${rows.length} sourates=${surahs.size} pages=${pages.size} (1..604) premier=${rows[0].surah}:${rows[0].ayah} dernier=${rows[rows.length - 1].surah}:${rows[rows.length - 1].ayah}`
);
console.log("\n=== VALIDATION (données disponibles) ===");
console.log(
  `échantillons sourates=${validationComparaisons.filter((c) => c.type === "surah").length}, pages=${validationComparaisons.filter((c) => c.type === "page").length}, crossPage=${validationComparaisons.filter((c) => c.type === "crossPage").length}, bornes hizb=${validationEighths.length}`
);
console.log("\n=== EIGHTHS ===");
console.log(`total=${eighths.length}, écarts=${eighthsEcarts.length}`);
if (eighthsEcarts.length > 0) console.log(JSON.stringify(eighthsEcarts, null, 2));
console.log("\n=== 30 REPÈRES INTERPOLÉS V2 ===");
for (const item of interpolated) {
  console.log(
    `${item.huitieme}: ${item.base} -> ${item.attendu ?? "?"} [${item.statut}]`
  );
}
console.log("\n=== 5 VERSETS POUR CONTRÔLE ===");
for (const item of echantillons) console.log(`${item.key} (page ${item.page})`);
console.log("\n=== ÉCARTS ===");
console.log(ecarts.length === 0 ? "aucun" : `${ecarts.length}`);
if (ecarts.length > 0) {
  for (const ecart of ecarts) console.log(`- [${ecart.categorie}] ${ecart.detail}`);
}
if (corrections.length > 0) {
  console.log(`\nCorrections SQL proposées : ${CORRECTIONS_PATH}`);
}
if (eighthsCorrections.length > 0) {
  console.log(
    `\nCorrections SQL proposées pour quran_warsh_eighths (${eighthsCorrections.length}) : ${EIGHTHS_CORRECTIONS_PATH}`
  );
}

if (ecarts.length > 0) {
  console.log("\nIMPORT REFUSÉ : au moins un contrôle bloquant a échoué.");
  await client.end();
  process.exit(1);
}

if (!APPLY) {
  console.log("\nSIMULATION : aucun import. Relancer avec APPLY=1 sur e2e.");
  await client.end();
  process.exit(0);
}

const boundaryParId = new Map();
for (const e of eighths) {
  for (let id = Number(e.start_id); id <= Number(e.end_id); id++) {
    boundaryParId.set(id, { hizb: Number(e.hizb), eighth: Number(e.number) });
  }
}

const crossPageParId = new Map(
  crossPage.map((item) => [Number(item.id), Number(item.page.split("-")[1])])
);

const ayahRows = rows.map((row) => {
  const boundary = boundaryParId.get(row.id);
  if (!boundary) {
    throw new Error(`Aucun huitième pour le verset id ${row.id} (${row.surah}:${row.ayah})`);
  }
  const pageEnd = crossPageParId.get(row.id) ?? row.page;
  return [
    row.id,
    row.surah,
    row.ayah,
    "",
    row.page,
    pageEnd,
    pageEnd !== row.page,
    row.juz,
    boundary.hizb,
    boundary.eighth,
    row.line_start,
    row.line_end,
  ];
});

const surahRows = repartition.map((s) => {
  const first = s.rows[0];
  const last = s.rows[s.rows.length - 1];
  const firstBoundary = boundaryParId.get(first.id);
  const lastBoundary = boundaryParId.get(last.id);
  if (!firstBoundary || !lastBoundary) {
    throw new Error(`Huitième manquant pour la sourate ${s.number}`);
  }
  return [
    s.number,
    s.name_ar,
    s.name_en,
    s.name_en,
    s.ayahs,
    s.pages[0],
    s.pages[1],
    s.juz[0],
    s.juz[1],
    firstBoundary.hizb,
    lastBoundary.hizb,
    firstBoundary.eighth,
    lastBoundary.eighth,
  ];
});

const placeholders = (n, largeur) =>
  Array.from({ length: n }, (_, i) =>
    `(${Array.from({ length: largeur }, (_, j) => `$${i * largeur + j + 1}`).join(",")})`
  ).join(",");

const batchSize = 500;
try {
  await client.query("begin");
  await client.query("delete from public.quran_warsh_ayahs");
  await client.query("delete from public.quran_warsh_surahs");

  for (let start = 0; start < ayahRows.length; start += batchSize) {
    const lot = ayahRows.slice(start, start + batchSize);
    await client.query(
      `insert into public.quran_warsh_ayahs
         (id, surah, ayah, text, page, page_end, spans_pages, juz, hizb, eighth, line_start, line_end)
       values ${placeholders(lot.length, 12)}`,
      lot.flat()
    );
  }

  await client.query(
    `insert into public.quran_warsh_surahs
       (number, name_ar, name_en, name_translit, ayah_count, start_page, end_page,
        juz_start, juz_end, hizb_start, hizb_end, eighth_start, eighth_end)
     values ${placeholders(surahRows.length, 13)}`,
    surahRows.flat()
  );

  const { rows: counts } = await client.query(
    `select
       (select count(*) from public.quran_warsh_ayahs)::int as ayahs,
       (select count(*) from public.quran_warsh_surahs)::int as surahs,
       (select count(*) from public.quran_warsh_eighths)::int as eighths`
  );
  if (counts[0].ayahs !== 6214 || counts[0].surahs !== 114 || counts[0].eighths !== 480) {
    throw new Error(`Compteurs après import inattendus : ${JSON.stringify(counts[0])}`);
  }
  await client.query("commit");
  rapport.importe = true;
  rapport.compteurs_apres_import = counts[0];
  writeFileSync(REPORT_PATH, `${JSON.stringify(rapport, null, 2)}\n`, "utf8");
  console.log("\nIMPORT E2E APPLIQUÉ :");
  console.log(JSON.stringify(counts[0]));
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  await client.end();
}

