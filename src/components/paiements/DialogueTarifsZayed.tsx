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
import type { TarifsPaiement } from "@/lib/fees";

const LIBELLES: Record<string, string> = {
  Jeudi: "Jeudi",
  Dimanche: "Dimanche",
  Lundi: "Nouraniya",
};

interface DialogueTarifsZayedProps {
  open: boolean;
  tarifs: TarifsPaiement;
  groupes: string[];
  onClose: () => void;
  onSave: (tarifs: TarifsPaiement) => Promise<boolean>;
}

export function DialogueTarifsZayed({
  open,
  tarifs,
  groupes,
  onClose,
  onSave,
}: DialogueTarifsZayedProps) {
  const [valeurs, setValeurs] = useState<Record<string, string>>(() =>
    Object.fromEntries(groupes.map((groupe) => [groupe, String(tarifs[groupe] ?? 0)]))
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValeurs(
      Object.fromEntries(
        groupes.map((groupe) => [groupe, String(tarifs[groupe] ?? 0)])
      )
    );
  }, [open, tarifs, groupes]);

  const enregistrer = async () => {
    const prochains: TarifsPaiement = {};
    for (const groupe of groupes) {
      const montant = Number(valeurs[groupe]);
      if (!Number.isFinite(montant) || montant < 0) {
        return;
      }
      prochains[groupe] = montant;
    }

    setSaving(true);
    try {
      await onSave(prochains);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(ouvert) => { if (!ouvert) onClose(); }}>
      <DialogContent data-testid="dialogue-tarifs-zayed">
        <DialogHeader>
          <DialogTitle>Tarifs des cotisations</DialogTitle>
          <DialogDescription>
            Modifiez le tarif mensuel par groupe. Les nouveaux tarifs
            s'appliquent à partir de décembre 2026 ; les mois antérieurs
            conservent les anciens tarifs. Le montant réellement reçu peut être
            supérieur au tarif lors d'un encaissement.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          {groupes.map((groupe) => (
            <div key={groupe} className="space-y-1">
              <Label htmlFor={`tarif-${groupe}`}>
                {LIBELLES[groupe] ?? groupe}
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id={`tarif-${groupe}`}
                  data-testid={`tarif-${groupe}`}
                  type="number"
                  min={0}
                  step="0.01"
                  value={valeurs[groupe] ?? ""}
                  onChange={(event) =>
                    setValeurs((actuel) => ({
                      ...actuel,
                      [groupe]: event.target.value,
                    }))
                  }
                />
                <span className="text-sm text-slate-500">€</span>
              </div>
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            data-testid="btn-enregistrer-tarifs"
            onClick={() => void enregistrer()}
            disabled={saving}
          >
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
