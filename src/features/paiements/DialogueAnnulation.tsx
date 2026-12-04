import { useState } from "react";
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
import { toast } from "sonner";
import { annuler } from "./donnees-app";
import type { Paiement } from "./regles";

interface DialogueAnnulationProps {
  paiement: Paiement | null;
  onClose: () => void;
  onDone: () => void;
}

export function DialogueAnnulation({
  paiement,
  onClose,
  onDone,
}: DialogueAnnulationProps) {
  const [motif, setMotif] = useState("");
  const [saving, setSaving] = useState(false);

  const valider = async () => {
    if (!paiement) return;
    if (!motif.trim()) {
      toast.error("Le motif d'annulation est obligatoire");
      return;
    }
    setSaving(true);
    try {
      await annuler(paiement, motif);
      toast.success("Paiement annulé, historique conservé");
      setMotif("");
      onDone();
      onClose();
    } catch {
      // donnees.ts affiche le toast.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!paiement} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Annuler le paiement</DialogTitle>
          <DialogDescription>
            Le paiement restera visible dans l'historique, barré et avec son motif.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="motif-annulation">Motif obligatoire</Label>
          <Input
            id="motif-annulation"
            data-testid="motif-annulation"
            value={motif}
            onChange={(event) => setMotif(event.target.value)}
            placeholder="Ex. erreur de saisie, doublon…"
            autoFocus
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            data-testid="btn-confirmer-annulation"
            variant="destructive"
            onClick={() => void valider()}
            disabled={saving || !motif.trim()}
          >
            {saving ? "Annulation…" : "Confirmer l'annulation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
