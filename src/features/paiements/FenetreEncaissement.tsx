import { useMemo, useState } from "react";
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
import type { Member } from "@/types/member";
import { aujourdhuiParis, encaisser } from "./donnees-app";
import { repartirPaiement, situationPlan } from "./regles";
import type { DonneesPaiements } from "./donnees";

interface FenetreEncaissementProps {
  member: Member;
  donnees: DonneesPaiements;
  onClose: () => void;
  onDone: () => void;
}

const MODES = [
  { value: "especes", label: "Espèces" },
  { value: "cheque", label: "Chèque" },
  { value: "virement", label: "Virement" },
  { value: "carte", label: "Carte" },
  { value: "plusieurs_fois", label: "Plusieurs fois" },
];

const toEuros = (cents: number) => (cents / 100).toFixed(2);

export function FenetreEncaissement({
  member,
  donnees,
  onClose,
  onDone,
}: FenetreEncaissementProps) {
  const echeances = useMemo(
    () => donnees.echeances.filter((e) => e.memberId === member.id),
    [donnees.echeances, member.id]
  );
  const paiements = useMemo(
    () => donnees.paiements.filter((p) => p.memberId === member.id),
    [donnees.paiements, member.id]
  );
  const situation = useMemo(
    () => situationPlan(echeances, paiements, aujourdhuiParis()),
    [echeances, paiements]
  );
  const prochaine = situation.echeances.find((e) => e.statut !== "payee");

  const [montant, setMontant] = useState(() =>
    prochaine ? toEuros(prochaine.resteCents) : ""
  );
  const [mode, setMode] = useState("especes");
  const [saving, setSaving] = useState(false);
  // UUIDs générés à l'ouverture de la fenêtre : un double clic rejoue le même id.
  const [ids] = useState(() =>
    Array.from({ length: 10 }, () => crypto.randomUUID())
  );

  const apercu = useMemo(() => {
    try {
      const valeur = Number(montant.replace(",", "."));
      if (!Number.isFinite(valeur) || valeur <= 0) {
        return { lignes: [], erreur: "Montant invalide" };
      }
      return {
        lignes: repartirPaiement(valeur, echeances, paiements, aujourdhuiParis()),
        erreur: null as string | null,
      };
    } catch (error) {
      return {
        lignes: [],
        erreur:
          error instanceof Error ? error.message : "Montant invalide",
      };
    }
  }, [montant, echeances, paiements]);

  const libelleEcheance = (id: string) => {
    const index = situation.echeances.findIndex((e) => e.echeance.id === id);
    return index >= 0
      ? `échéance ${situation.echeances[index].echeance.numero}`
      : "échéance";
  };

  const valider = async () => {
    if (apercu.erreur || apercu.lignes.length === 0) return;
    setSaving(true);
    try {
      await encaisser(
        apercu.lignes.map((ligne, index) => ({
          id: ids[index],
          memberId: member.id,
          montant: ligne.montant,
          echeanceId: ligne.echeanceId,
          mois: null,
          mode,
        }))
      );
      toast.success("Encaissement enregistré");
      onDone();
      onClose();
    } catch {
      // donnees.ts affiche le toast.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        data-testid="fenetre-encaissement"
        className="max-h-[90vh] max-w-lg overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            Encaisser — {member.firstName} {member.lastName}
          </DialogTitle>
          <DialogDescription>
            Reste dû : {(situation.resteCents / 100).toFixed(2)} €. Le montant est
            réparti sur les échéances les plus anciennes.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="montant-encaissement">Montant (€)</Label>
              <Input
                id="montant-encaissement"
                data-testid="montant-encaissement"
                inputMode="decimal"
                value={montant}
                onChange={(e) => setMontant(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mode-encaissement">Mode</Label>
              <select
                id="mode-encaissement"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                {MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl border bg-slate-50 p-3 text-sm">
            <p className="mb-2 font-semibold text-slate-700">Aperçu de la répartition</p>
            {apercu.erreur ? (
              <p data-testid="erreur-encaissement" className="text-rose-600">
                {apercu.erreur}
              </p>
            ) : (
              <ul className="space-y-1">
                {apercu.lignes.map((ligne) => (
                  <li key={ligne.echeanceId}>
                    {(ligne.montant / 1).toFixed(2)} € →{" "}
                    {libelleEcheance(ligne.echeanceId)}
                  </li>
                ))}
                {apercu.lignes.length === 0 && <li>Aucune échéance à encaisser.</li>}
              </ul>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            data-testid="btn-valider-encaissement"
            onClick={() => void valider()}
            disabled={saving || !!apercu.erreur || apercu.lignes.length === 0}
          >
            {saving ? "Encaissement…" : "Valider l'encaissement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
