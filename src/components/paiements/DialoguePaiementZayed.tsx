import { useEffect, useState } from "react";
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
import type { Member } from "@/types/member";

interface DialoguePaiementZayedProps {
  membre: Member | null;
  mois: string;
  tarif: number;
  mode?: "creer" | "corriger";
  onClose: () => void;
  onValider: (montant: number) => Promise<void>;
}

const euros = (valeur: number): string =>
  `${valeur.toFixed(2).replace(".", ",")} €`;

export function DialoguePaiementZayed({
  membre,
  mois,
  tarif,
  mode = "creer",
  onClose,
  onValider,
}: DialoguePaiementZayedProps) {
  const [montant, setMontant] = useState(String(tarif));
  const [saving, setSaving] = useState(false);
  const correction = mode === "corriger";

  useEffect(() => {
    if (membre) setMontant(String(tarif));
  }, [membre, tarif, mode]);

  const valeur = Number(montant);
  const supplement = Number.isFinite(valeur) ? valeur - tarif : 0;

  const valider = async () => {
    if (!Number.isFinite(valeur) || valeur <= 0) return;
    setSaving(true);
    try {
      await onValider(valeur);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(membre)} onOpenChange={(ouvert) => { if (!ouvert) onClose(); }}>
      <DialogContent data-testid="dialogue-paiement-zayed">
        <DialogHeader>
          <DialogTitle>
            {correction
              ? "Corriger le montant reçu"
              : "Encaisser la cotisation"}
          </DialogTitle>
          <DialogDescription>
            {membre ? `${membre.firstName} ${membre.lastName}` : ""} — {mois}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            Tarif prévu : <strong>{euros(tarif)}</strong>
          </div>
          <div className="space-y-1">
            <Label htmlFor="montant-recu-zayed">Montant réellement reçu</Label>
            <div className="flex items-center gap-2">
              <Input
                id="montant-recu-zayed"
                data-testid="montant-recu-zayed"
                type="number"
                min={0}
                step="0.01"
                value={montant}
                onChange={(event) => setMontant(event.target.value)}
              />
              <span className="text-sm text-slate-500">€</span>
            </div>
          </div>
          {supplement > 0.005 && (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              Supplément reçu : <strong>{euros(supplement)}</strong> (le tarif
              reste {euros(tarif)}).
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            data-testid="btn-valider-paiement-zayed"
            onClick={() => void valider()}
            disabled={saving || !Number.isFinite(valeur) || valeur <= 0}
          >
            {saving
              ? "Enregistrement…"
              : correction
              ? "Enregistrer la correction"
              : "Enregistrer le paiement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
