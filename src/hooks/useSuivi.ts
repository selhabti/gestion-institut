import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { samediDe } from "@/features/memo/logic";
import {
  preparerSeance,
  rejouer,
  type Brouillon,
  type Eleve,
  type Etat,
  type Referentiel,
  type Saisie,
  type Seance,
} from "@/features/memo/tour";
import {
  chargerReferentiel,
  eleveDepuisLigne,
  estSamedi,
  ligneDepuisSeance,
  normaliserRiwaya,
  seanceDepuisLigne,
  WARSH_MESSAGE,
  WarshIndisponibleError,
  type Riwaya,
  type SeanceRow,
  type SeanceSuivi,
  type SourceReferentiel,
  type SuiviEleveRow,
} from "@/features/memo/adapter";

const PAGE_AYAHS = 1000;
const MAX_AYAHS = 10000;

const sourceSupabase: SourceReferentiel = {
  chargerAyahs: async () => {
    const ayahs = [];
    for (let debut = 0; ; debut += PAGE_AYAHS) {
      const { data, error } = await supabase
        .from("quran_ayahs")
        .select("surah,ayah,page")
        .order("surah")
        .order("ayah")
        .range(debut, debut + PAGE_AYAHS - 1);
      if (error) throw error;

      const lot = (data ?? []) as {
        surah: number;
        ayah: number;
        page: number;
      }[];
      for (const row of lot) {
        ayahs.push({
          sourate: row.surah,
          verset: row.ayah,
          page: row.page,
        });
      }
      if (lot.length < PAGE_AYAHS) break;
      if (ayahs.length > MAX_AYAHS) {
        throw new Error("Référentiel Hafs trop volumineux ou pagination invalide.");
      }
    }
    return ayahs;
  },
  chargerRubsHafs: async () => {
    const { data, error } = await supabase
      .from("quran_rubs")
      .select("start_surah,start_ayah")
      .order("number");
    if (error) throw error;
    return (data ?? []) as { start_surah: number; start_ayah: number }[];
  },
};

const chargerRiwayaMembre = async (memberId: string): Promise<string | null> => {
  const { data, error } = await supabase
    .from("members")
    .select("riwaya")
    .eq("id", memberId)
    .maybeSingle();
  if (error) throw error;
  return (data as { riwaya?: string | null } | null)?.riwaya ?? null;
};

const chargerSuiviRow = async (
  memberId: string
): Promise<SuiviEleveRow | null> => {
  const { data, error } = await supabase
    .from("suivi_eleves")
    .select("*")
    .eq("eleve_id", memberId)
    .maybeSingle();
  if (error) throw error;
  return (data as SuiviEleveRow | null) ?? null;
};

const chargerSeancesRows = async (memberId: string): Promise<SeanceRow[]> => {
  const { data, error } = await supabase
    .from("seances_suivi")
    .select("*")
    .eq("eleve_id", memberId)
    .order("samedi", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SeanceRow[];
};

const enregistrerSeanceRow = async (row: SeanceRow): Promise<void> => {
  const { error } = await supabase.from("seances_suivi").upsert(row, {
    onConflict: "eleve_id,samedi",
  });
  if (error) throw error;
};

export const useSuivi = (memberId: string | null) => {
  const [riwaya, setRiwaya] = useState<Riwaya>("hafs");
  const [warshIndisponible, setWarshIndisponible] = useState(false);
  const [eleve, setEleve] = useState<Eleve | null>(null);
  const [referentiel, setReferentiel] = useState<Referentiel | null>(null);
  const [seances, setSeances] = useState<SeanceSuivi[]>([]);
  const [samedi, setSamedi] = useState(() => samediDe(new Date()));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<boolean> => {
    if (!memberId) {
      setRiwaya("hafs");
      setWarshIndisponible(false);
      setEleve(null);
      setReferentiel(null);
      setSeances([]);
      setError(null);
      return true;
    }

    setLoading(true);
    setError(null);
    try {
      const [riwayaMembre, suivi] = await Promise.all([
        chargerRiwayaMembre(memberId),
        chargerSuiviRow(memberId),
      ]);
      const riwayaChargee = normaliserRiwaya(suivi?.riwaya ?? riwayaMembre);
      setRiwaya(riwayaChargee);

      if (riwayaChargee === "warsh") {
        setWarshIndisponible(true);
        setEleve(null);
        setReferentiel(null);
        setSeances([]);
        return true;
      }

      setWarshIndisponible(false);
      const ref = await chargerReferentiel("hafs", sourceSupabase);
      setReferentiel(ref);

      if (!suivi) {
        setEleve(null);
        setSeances([]);
        return true;
      }

      const rows = await chargerSeancesRows(memberId);
      setEleve(eleveDepuisLigne(suivi, ref));
      setSeances(rows.map(seanceDepuisLigne));
      return true;
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Chargement du suivi impossible.";
      setError(message);
      console.error("Erreur chargement suivi V3:", cause);
      toast.error("Impossible de charger le suivi de mémorisation");
      return false;
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    void load();
  }, [load]);

  const replay = useMemo(() => {
    if (!eleve || !referentiel) return null;
    return rejouer(eleve, referentiel, seances);
  }, [eleve, referentiel, seances]);

  const etat: Etat | null = replay?.etat ?? null;
  const avertissements = replay?.avertissements ?? [];

  const seanceExistante = useMemo(
    () =>
      seances.find((seance) => seance.brouillon.samedi === samedi) ?? null,
    [seances, samedi]
  );

  const brouillon = useMemo<Brouillon | null>(() => {
    if (seanceExistante) return seanceExistante.brouillon;
    if (!eleve || !referentiel || !estSamedi(samedi)) return null;
    return preparerSeance(etat ?? rejouer(eleve, referentiel, seances).etat, eleve, referentiel, samedi);
  }, [seanceExistante, eleve, referentiel, etat, seances, samedi]);

  const preparer = useCallback(
    (date: string): Brouillon | null => {
      if (!eleve || !referentiel || !estSamedi(date)) return null;
      const existante = seances.find(
        (seance) => seance.brouillon.samedi === date
      );
      if (existante) return existante.brouillon;
      const avant = seances.filter(
        (seance) => seance.brouillon.samedi < date && seance.saisie !== null
      );
      return preparerSeance(
        rejouer(eleve, referentiel, avant).etat,
        eleve,
        referentiel,
        date
      );
    },
    [eleve, referentiel, seances]
  );

  const etatAvant = useCallback(
    (date: string): Etat | null => {
      if (!eleve || !referentiel) return null;
      const avant = seances.filter(
        (seance) => seance.brouillon.samedi < date && seance.saisie !== null
      );
      return rejouer(eleve, referentiel, avant).etat;
    },
    [eleve, referentiel, seances]
  );

  const enregistrer = useCallback(
    async (
      saisie: Saisie,
      note: number | null = null,
      commentaire: string | null = null
    ) => {
      if (!memberId) return;
      if (warshIndisponible) throw new WarshIndisponibleError();
      if (!eleve || !brouillon) {
        throw new Error("Aucune séance préparée à enregistrer.");
      }

      setSaving(true);
      try {
        await enregistrerSeanceRow(
          ligneDepuisSeance(
            memberId,
            { brouillon, saisie },
            note,
            commentaire
          )
        );
        const ok = await load();
        if (ok) toast.success("Séance de suivi enregistrée");
      } catch (cause) {
        const message =
          cause instanceof Error ? cause.message : "Enregistrement impossible.";
        setError(message);
        console.error("Erreur enregistrement suivi V3:", cause);
        toast.error("Impossible d'enregistrer la séance de suivi");
        throw cause;
      } finally {
        setSaving(false);
      }
    },
    [memberId, warshIndisponible, eleve, brouillon, load]
  );

  return {
    riwaya,
    warshIndisponible,
    warshMessage: WARSH_MESSAGE,
    eleve,
    referentiel,
    seances,
    samedi,
    setSamedi,
    brouillon,
    seanceExistante,
    etat,
    avertissements,
    loading,
    saving,
    error,
    preparer,
    etatAvant,
    enregistrer,
    recharger: load,
  };
};
