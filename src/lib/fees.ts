// Tarifs de cotisation mensuelle par groupe
export const DEFAULT_MONTHLY_FEE = 20;

export const DEFAULT_GROUP_FEES: Record<string, number> = {
  Jeudi: 15,
  Dimanche: 20,
  Lundi: 20,
  Mercredi: 20,
  Samedi: 20,
  "Samedi+Dimanche": 20,
};

/**
 * Mois à partir duquel les tarifs personnalisés Zayed s'appliquent.
 * Les mois antérieurs (historique) conservent leurs anciens tarifs.
 */
export const TARIFS_EFFECTIFS_DEPUIS = "2026-12";

const TARIFS_HISTORIQUES: Record<string, number> = {
  Jeudi: 10,
  Dimanche: 20,
  Lundi: 20,
  Mercredi: 20,
  Samedi: 20,
  "Samedi+Dimanche": 20,
};

export type TarifsPaiement = Record<string, number>;

export const getGroupFee = (
  group: string,
  tarifs?: TarifsPaiement,
  mois?: string
): number => {
  if (mois && mois < TARIFS_EFFECTIFS_DEPUIS) {
    return TARIFS_HISTORIQUES[group] ?? DEFAULT_MONTHLY_FEE;
  }

  const surcharge = tarifs?.[group];
  if (typeof surcharge === "number" && Number.isFinite(surcharge) && surcharge >= 0) {
    return surcharge;
  }
  return DEFAULT_GROUP_FEES[group] ?? DEFAULT_MONTHLY_FEE;
};
