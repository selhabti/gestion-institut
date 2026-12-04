import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  annuler,
  aujourdhuiParis,
  chargerEcheances,
  chargerPaiements,
  encaisser,
  enregistrerPlan,
} from "@/features/paiements/donnees-app";

export const TOTAL_DUE = 150;
export const MAX_INSTALLMENTS = 5;

export interface PlanEntry {
  id: string;
  member_id: string;
  number: number;
  amount: number;
  due_date: string;
  estPayee: boolean;
}

export interface PlanInstallmentInput {
  amount: number;
  dueDate: string; // YYYY-MM-DD
}

export const usePaymentPlan = (
  memberId: string | null,
  enabled: boolean,
  onChanged?: () => void
) => {
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!memberId) return;
    setLoading(true);
    try {
      const [echeances, paiements] = await Promise.all([
        chargerEcheances(memberId),
        chargerPaiements(memberId),
      ]);
      setEntries(
        echeances.map((e) => {
          const paiement = paiements.find(
            (p) => p.statut === "valide" && p.echeanceId === e.id
          );
          return {
            id: e.id,
            member_id: e.memberId,
            number: e.numero,
            amount: e.montant,
            due_date: e.dateEcheance,
            estPayee: Boolean(paiement),
          };
        })
      );
    } catch (error) {
      console.error("Erreur chargement plan de paiement:", error);
      toast.error("Impossible de charger le plan de paiement");
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    if (enabled && memberId) load();
  }, [enabled, memberId, load]);

  const createPlan = useCallback(
    async (installments: PlanInstallmentInput[]) => {
      if (!memberId) return;
      try {
        await enregistrerPlan(
          memberId,
          installments.map((it, i) => ({
            numero: i + 1,
            montant: it.amount,
            dateEcheance: it.dueDate,
          }))
        );
        await load();
        toast.success("Plan de paiement enregistré");
        onChanged?.();
      } catch {
        // donnees.ts affiche déjà le toast explicite.
      }
    },
    [memberId, load, onChanged]
  );

  const markPaid = useCallback(
    async (entry: PlanEntry, paid: boolean) => {
      try {
        if (paid) {
          await encaisser([
            {
              id: crypto.randomUUID(),
              memberId: entry.member_id,
              montant: Number(entry.amount),
              echeanceId: entry.id,
              mois: null,
              mode: "plusieurs_fois",
            },
          ]);
        } else {
          const paiements = await chargerPaiements(entry.member_id);
          const paiement = paiements.find(
            (p) => p.statut === "valide" && p.echeanceId === entry.id
          );
          if (!paiement) {
            toast.error("Aucun paiement valide à annuler pour cette échéance");
            return;
          }
          const motif = window.prompt(
            "Motif d'annulation (obligatoire) :"
          );
          if (!motif?.trim()) {
            toast.error("Le motif d'annulation est obligatoire");
            return;
          }
          await annuler(paiement, motif);
        }
        await load();
        onChanged?.();
      } catch {
        // donnees.ts affiche déjà le toast explicite.
      }
    },
    [load, onChanged]
  );

  const deletePlan = useCallback(async () => {
    toast.error(
      "La suppression d'un plan n'est plus disponible : modifiez les échéances non payées."
    );
  }, []);

  const total = entries.reduce((s, e) => s + Number(e.amount || 0), 0);
  const paidTotal = entries
    .filter((e) => e.estPayee)
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const hasOverdue = entries.some(
    (e) =>
      !e.estPayee &&
      e.due_date != null &&
      e.due_date < aujourdhuiParis()
  );

  return {
    entries,
    loading,
    total,
    paidTotal,
    hasOverdue,
    createPlan,
    markPaid,
    deletePlan,
    reload: load,
  };
};
