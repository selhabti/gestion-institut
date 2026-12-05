import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { DEFAULT_GROUP_FEES, type TarifsPaiement } from "@/lib/fees";

const CLE_LOCAL = "zayed_tarifs_v1";
const CLE_MAJ_JEUDI_15 = "zayed_tarifs_jeudi_15";

const normaliser = (valeur: unknown): TarifsPaiement => {
  const tarifs: TarifsPaiement = { ...DEFAULT_GROUP_FEES };
  if (!valeur || typeof valeur !== "object") return tarifs;

  for (const [groupe, montant] of Object.entries(valeur)) {
    const nombre = Number(montant);
    if (Number.isFinite(nombre) && nombre >= 0) {
      tarifs[groupe] = nombre;
    }
  }
  return tarifs;
};

const lireLocal = (): TarifsPaiement | null => {
  try {
    const brut = globalThis.localStorage?.getItem(CLE_LOCAL);
    if (!brut) return null;
    const tarifs = normaliser(JSON.parse(brut));
    if (
      tarifs.Jeudi === 10 &&
      globalThis.localStorage?.getItem(CLE_MAJ_JEUDI_15) !== "1"
    ) {
      tarifs.Jeudi = 15;
      globalThis.localStorage?.setItem(CLE_MAJ_JEUDI_15, "1");
      globalThis.localStorage?.setItem(CLE_LOCAL, JSON.stringify(tarifs));
    }
    return tarifs;
  } catch {
    return null;
  }
};

const ecrireLocal = (tarifs: TarifsPaiement): void => {
  try {
    globalThis.localStorage?.setItem(CLE_LOCAL, JSON.stringify(tarifs));
  } catch {
    // stockage local indisponible
  }
};

/** Tarifs Zayed : partagés via Neon quand la migration est appliquée, sinon locaux. */
export const usePaymentTarifs = () => {
  const [tarifs, setTarifs] = useState<TarifsPaiement>(() => {
    return lireLocal() ?? { ...DEFAULT_GROUP_FEES };
  });
  const [partages, setPartages] = useState(false);

  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const { data, error } = await supabase
          .from("payment_tarifs")
          .select("group_type,amount");
        if (error) throw error;
        if (!actif || !data?.length) return;

        const surcharges: TarifsPaiement = {};
        for (const ligne of data as { group_type: string; amount: number }[]) {
          const montant = Number(ligne.amount);
          if (Number.isFinite(montant) && montant >= 0) {
            surcharges[ligne.group_type] = montant;
          }
        }
        setTarifs((actuel) => ({ ...actuel, ...surcharges }));
        setPartages(true);
        ecrireLocal({ ...DEFAULT_GROUP_FEES, ...surcharges });
      } catch {
        // Table pas encore migrée : les tarifs locaux restent utilisables.
        setPartages(false);
      }
    })();
    return () => {
      actif = false;
    };
  }, []);

  const enregistrer = useCallback(async (prochain: TarifsPaiement) => {
    const tarifsPropres = normaliser(prochain);
    setTarifs(tarifsPropres);
    ecrireLocal(tarifsPropres);

    try {
      const lignes = Object.entries(tarifsPropres).map(([group_type, amount]) => ({
        group_type,
        amount,
        updated_at: new Date().toISOString(),
      }));
      const { error } = await supabase
        .from("payment_tarifs")
        .upsert(lignes, { onConflict: "group_type" });
      if (error) throw error;
      setPartages(true);
      return true;
    } catch {
      setPartages(false);
      return false;
    }
  }, []);

  return { tarifs, partages, enregistrer };
};
