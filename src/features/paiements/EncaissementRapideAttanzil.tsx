import { useEffect, useState } from "react";
import type { Member, PaymentMode } from "@/types/member";
import { PaymentModal } from "@/components/attendance/PaymentModal";
import { detecterSchemaPaiements, chargerDonneesPaiements } from "./donnees-app";
import type { DonneesPaiements, SchemaPaiements } from "./donnees";
import { FenetreEncaissement } from "./FenetreEncaissement";

interface EncaissementRapideProps {
  member: Member;
  onClose: () => void;
  onDone: () => void;
  onLegacySubmit: (
    memberId: string,
    amount?: number,
    mode?: PaymentMode,
    installmentLabel?: string
  ) => void;
}

export function EncaissementRapideAttanzil({
  member,
  onClose,
  onDone,
  onLegacySubmit,
}: EncaissementRapideProps) {
  const [mode, setMode] = useState<SchemaPaiements | null>(null);
  const [donnees, setDonnees] = useState<DonneesPaiements | null>(null);

  useEffect(() => {
    let actif = true;
    void detecterSchemaPaiements()
      .then(async (schema) => {
        if (!actif) return;
        setMode(schema);
        if (schema === "nouveau") {
          const data = await chargerDonneesPaiements(member.id);
          if (actif) setDonnees(data);
        }
      })
      .catch(() => {
        if (actif) setMode("ancien");
      });
    return () => {
      actif = false;
    };
  }, [member.id]);

  if (!mode) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
        <div className="rounded-xl bg-white p-6 text-sm text-slate-600">
          Chargement de la fenêtre d'encaissement…
        </div>
      </div>
    );
  }

  if (mode === "ancien") {
    return (
      <PaymentModal
        member={member}
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        onSubmit={(id, amount, paymentMode, label) => {
          onLegacySubmit(id, amount, paymentMode, label);
          onDone();
        }}
      />
    );
  }

  if (!donnees) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
        <div className="rounded-xl bg-white p-6 text-sm text-slate-600">
          Chargement de la fenêtre d'encaissement…
        </div>
      </div>
    );
  }

  return (
    <FenetreEncaissement
      member={member}
      donnees={donnees}
      onClose={onClose}
      onDone={onDone}
    />
  );
}
