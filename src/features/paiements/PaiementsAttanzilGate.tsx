import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { Member } from "@/types/member";
import { PaymentsAdminTab } from "@/pages/DashboardPage/components/PaymentsAdminTab";
import { detecterSchemaPaiements } from "./donnees-app";
import type { SchemaPaiements } from "./donnees";
import { PaiementsAttanzilTab } from "./PaiementsAttanzilTab";

interface PaiementsAttanzilGateProps {
  members: Member[];
  onDataChanged?: () => void;
}

export function PaiementsAttanzilGate({
  members,
  onDataChanged,
}: PaiementsAttanzilGateProps) {
  const [mode, setMode] = useState<SchemaPaiements | null>(null);

  useEffect(() => {
    let actif = true;
    void detecterSchemaPaiements()
      .then((schema) => {
        if (actif) setMode(schema);
      })
      .catch(() => {
        if (actif) setMode("ancien");
      });
    return () => {
      actif = false;
    };
  }, []);

  if (!mode) {
    return (
      <div className="py-10 text-center text-sm text-slate-500">
        Vérification de la base de paiement…
      </div>
    );
  }

  if (mode === "ancien") {
    return (
      <div className="space-y-3">
        <div
          data-testid="bandeau-migration-paiements"
          className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Nouvelle gestion des paiements : migration de la base en attente.
        </div>
        <PaymentsAdminTab members={members} onDataChanged={onDataChanged} />
      </div>
    );
  }

  return (
    <PaiementsAttanzilTab members={members} onDataChanged={onDataChanged} />
  );
}
