import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import type { Member } from "@/types/member";
import { aujourdhuiParis, enregistrerPlan } from "./donnees-app";
import {
  proposerPlan,
  type Echeance,
  type Paiement,
} from "./regles";

interface LignePlan {
  id?: string;
  numero: number;
  montant: number;
  dateEcheance: string;
  payee: boolean;
}

interface DialoguePlanProps {
  member: Member | null;
  echeances: Echeance[];
  paiements: Paiement[];
  onClose: () => void;
  onDone: () => void;
}

const moisCourant = () => aujourdhuiParis().slice(0, 7);

export function DialoguePlan({
  member,
  echeances,
  paiements,
  onClose,
  onDone,
}: DialoguePlanProps) {
  const existant = echeances.length > 0;
  const payees = useMemo(
    () =>
      new Set(
        paiements
          .filter((p) => p.statut === "valide" && p.echeanceId)
          .map((p) => p.echeanceId as string)
      ),
    [paiements]
  );

  const [premierMois, setPremierMois] = useState(
    () => echeances[0]?.dateEcheance.slice(0, 7) ?? moisCourant()
  );
  const [total, setTotal] = useState(() =>
    echeances.reduce((sum, e) => sum + e.montant, 0) || 150
  );
  const [nb, setNb] = useState(() => echeances.length || 5);
  const [lignes, setLignes] = useState<LignePlan[]>(() =>
    existant
      ? echeances.map((e) => ({
          id: e.id,
          numero: e.numero,
          montant: e.montant,
          dateEcheance: e.dateEcheance,
          payee: payees.has(e.id),
        }))
      : proposerPlan(150, 5, moisCourant()).map((e) => ({
          ...e,
          payee: false,
        }))
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (existant) return;
    setLignes(
      proposerPlan(total, nb, premierMois).map((e) => ({
        ...e,
        payee: false,
      }))
    );
  }, [existant, total, nb, premierMois]);

  const modifierLigne = (index: number, updates: Partial<LignePlan>) => {
    setLignes((prev) =>
      prev.map((ligne, i) => (i === index ? { ...ligne, ...updates } : ligne))
    );
  };

  const valider = async () => {
    if (!member) return;
    const negatives = lignes.some((l) => !(l.montant > 0));
    if (negatives) {
      toast.error("Chaque échéance doit avoir un montant positif");
      return;
    }
    setSaving(true);
    try {
      await enregistrerPlan(
        member.id,
        lignes.map((l) => ({
          id: l.id,
          numero: l.numero,
          montant: l.montant,
          dateEcheance: l.dateEcheance,
        }))
      );
      toast.success(existant ? "Plan modifié" : "Plan créé");
      onDone();
      onClose();
    } catch {
      // donnees.ts affiche le toast.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!member} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        data-testid="dialogue-plan"
        className="max-h-[90vh] max-w-lg overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            {existant ? "Modifier le plan" : "Créer un plan"} —{" "}
            {member ? `${member.firstName} ${member.lastName}` : ""}
          </DialogTitle>
          <DialogDescription>
            Total en 1 à 5 échéances, une par mois, au 1er du mois. Une échéance
            payée ne peut plus être modifiée.
          </DialogDescription>
        </DialogHeader>

        {!existant && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="plan-total">Total (€)</Label>
              <Input
                id="plan-total"
                type="number"
                min={0}
                step="0.01"
                value={total}
                onChange={(e) => setTotal(Number(e.target.value) || 0)}
              />
            </div>
            <div className="space-y-1">
              <Label>Échéances</Label>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Button
                    key={n}
                    type="button"
                    size="sm"
                    variant={nb === n ? "default" : "outline"}
                    onClick={() => setNb(n)}
                  >
                    {n}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="plan-mois">Premier mois</Label>
              <Input
                id="plan-mois"
                type="month"
                value={premierMois}
                onChange={(e) => setPremierMois(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="space-y-2">
          {lignes.map((ligne, index) => (
            <div
              key={`${ligne.numero}-${ligne.id ?? index}`}
              className={`flex flex-wrap items-center gap-2 rounded-xl border p-2 ${
                ligne.payee ? "bg-emerald-50 border-emerald-200" : "bg-slate-50"
              }`}
            >
              <span className="w-8 text-sm font-semibold">{ligne.numero}</span>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={ligne.montant}
                disabled={ligne.payee}
                onChange={(e) =>
                  modifierLigne(index, {
                    montant: Number(e.target.value) || 0,
                  })
                }
                className="w-24"
              />
              <span className="text-sm text-slate-500">€</span>
              <Input
                type="date"
                value={ligne.dateEcheance}
                disabled={ligne.payee}
                onChange={(e) =>
                  modifierLigne(index, { dateEcheance: e.target.value })
                }
                className="w-40"
              />
              {ligne.payee && (
                <Badge className="bg-emerald-500 text-white">Payée</Badge>
              )}
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            data-testid="btn-valider-plan"
            onClick={() => void valider()}
            disabled={saving}
          >
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
