// src/pages/DashboardPage/components/MonthlyPaymentsTab.tsx
import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Wallet,
  Search,
  CreditCard,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import type { Member } from "@/types/member";
import { capitalize } from "@/lib/utils";
import { getGroupFee } from "@/lib/fees";
import { formatDateForInput } from "@/utils/dateUtils";
import { usePaymentExclusions } from "@/hooks/usePaymentExclusions";
import { getCurrentInstitutId, getInstitutGroups } from "@/lib/institutes";
import { usePaymentTarifs } from "@/hooks/usePaymentTarifs";
import { DialoguePaiementZayed } from "@/components/paiements/DialoguePaiementZayed";
import { DialogueTarifsZayed } from "@/components/paiements/DialogueTarifsZayed";
import {
  annuler,
  chargerPaiements,
  encaisser,
} from "@/features/paiements/donnees-app";

const MONTHS_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

// Mois courant au format YYYY-MM (heure locale)
const currentMonth = () => formatDateForInput(new Date()).slice(0, 7);

const monthLabel = (ym: string) => {
  const [year, month] = ym.split("-").map(Number);
  return `${MONTHS_FR[month - 1] ?? ""} ${year}`;
};

interface MonthlyPaymentsTabProps {
  members: Member[];
  onDataChanged?: () => void;
  canManageTarifs?: boolean;
}

type LignePaiement = {
  member: Member;
  fee: number;
  paiement: Member["payments"][number] | null;
  montantPaye: number | null;
  reste: number;
  isExcluded: boolean;
};

const euros = (valeur: number): string =>
  `${valeur.toFixed(2).replace(".", ",")} €`;

const normaliserRecherche = (valeur: string): string =>
  valeur
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const GROUPES_TARIFS = ["Jeudi", "Dimanche", "Lundi"] as const;

export function MonthlyPaymentsTab({
  members,
  onDataChanged,
  canManageTarifs = false,
}: MonthlyPaymentsTabProps) {
  const [search, setSearch] = useState("");
  const [groupeFiltre, setGroupeFiltre] = useState("tous");
  const [statutFiltre, setStatutFiltre] = useState("tous");
  const [month, setMonth] = useState(currentMonth);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Overrides locaux : `${month}:${memberId}` -> paymentId (null = non payé)
  const [overrides, setOverrides] = useState<Record<string, string | null>>({});
  const [montants, setMontants] = useState<Record<string, number>>({});
  const [paiementEnCours, setPaiementEnCours] = useState<{
    row: LignePaiement;
    montant: number;
    mode: "creer" | "corriger";
  } | null>(null);
  const [tarifsOuverts, setTarifsOuverts] = useState(false);
  const { tarifs, enregistrer } = usePaymentTarifs();
  const { excluded, exclude, include } = usePaymentExclusions(month);
  const isAttanzil = getCurrentInstitutId() === "attanzil";
  const groupesDisponibles = getInstitutGroups();

  const shiftMonth = (delta: number) => {
    const [year, monthNumber] = month.split("-").map(Number);
    const d = new Date(year, monthNumber - 1 + delta, 1);
    setMonth(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
    );
  };

  const paiementOf = (m: Member): LignePaiement["paiement"] => {
    const key = `${month}:${m.id}`;
    const existant =
      (m.payments || []).find(
        (pp) => String(pp.date || "").slice(0, 7) === month
      ) ?? null;

    if (key in overrides) {
      const id = overrides[key];
      if (!id) return null;
      return {
        id,
        date: existant?.date ?? `${month}-01`,
        amount: montants[key] ?? existant?.amount ?? 0,
        mode: existant?.mode ?? "mensuel",
        installmentLabel: existant?.installmentLabel ?? null,
      };
    }

    return existant;
  };

  const rows = useMemo(
    () =>
      members
        .filter(
          (m) =>
            (groupeFiltre === "tous" || m.group === groupeFiltre) &&
            normaliserRecherche(
              `${m.firstName} ${m.lastName} ${m.group}`
            ).includes(normaliserRecherche(search))
        )
        .map((m) => {
          const fee = getGroupFee(m.group, tarifs, month);
          const paiement = paiementOf(m);
          const cle = `${month}:${m.id}`;
          const montantPaye = paiement
            ? montants[cle] ?? Number(paiement.amount ?? fee)
            : null;
          return {
            member: m,
            fee,
            paiement,
            montantPaye,
            reste:
              montantPaye == null
                ? fee
                : Math.max(0, fee - montantPaye),
            isExcluded: excluded.has(m.id),
          } satisfies LignePaiement;
        })
        .sort((a, b) => a.member.lastName.localeCompare(b.member.lastName)),
    [
      members,
      search,
      groupeFiltre,
      overrides,
      month,
      excluded,
      tarifs,
      montants,
    ]
  );

  const activeRows = rows.filter((r) => !r.isExcluded);
  const lateRows = activeRows.filter((r) => r.reste > 0);
  const rowsAffichees = rows.filter((r) => {
    if (statutFiltre === "retard") return r.reste > 0;
    if (statutFiltre === "partiel") {
      return Boolean(r.paiement) && r.reste > 0;
    }
    if (statutFiltre === "paye") {
      return Boolean(r.paiement) && r.reste === 0;
    }
    return true;
  });

  const markPaid = async (row: LignePaiement, montant: number) => {
    setBusyId(row.member.id);
    try {
      if (isAttanzil) {
        const id = crypto.randomUUID();
        await encaisser([
          {
            id,
            memberId: row.member.id,
            montant,
            echeanceId: null,
            mois: month,
            mode: "mensuel",
          },
        ]);
        setOverrides((prev) => ({
          ...prev,
          [`${month}:${row.member.id}`]: id,
        }));
        setMontants((prev) => ({
          ...prev,
          [`${month}:${row.member.id}`]: montant,
        }));
        toast.success(
          `Paiement de ${euros(montant)} enregistré pour ${monthLabel(month)}`
        );
        onDataChanged?.();
        return;
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();
      // Paiement d'un mois antérieur : daté dans ce mois (le 1er).
      const paymentDate =
        month === currentMonth()
          ? formatDateForInput(new Date())
          : `${month}-01`;

      const { data, error } = await supabase
        .from("payments")
        .insert({
          member_id: row.member.id,
          payment_date: paymentDate,
          amount: montant,
          created_by: user?.id ?? null,
        })
        .select()
        .single();
      if (error) throw error;
      setOverrides((prev) => ({
        ...prev,
        [`${month}:${row.member.id}`]: data.id,
      }));
      setMontants((prev) => ({
        ...prev,
        [`${month}:${row.member.id}`]: montant,
      }));
      toast.success(
        `Paiement de ${euros(montant)} enregistré pour ${monthLabel(month)}`
      );
      onDataChanged?.();
    } catch (error) {
      console.error(error);
      toast.error("Erreur lors du paiement");
    } finally {
      setBusyId(null);
    }
  };

  const unmark = async (row: LignePaiement) => {
    if (!row.paiement) return;

    if (isAttanzil) {
      setBusyId(row.member.id);
      try {
        const paiements = await chargerPaiements(row.member.id);
        const paiement = paiements.find(
          (p) =>
            p.statut === "valide" &&
            (p.mois === month ||
              (p.payeLe && p.payeLe.slice(0, 7) === month))
        );
        if (!paiement) {
          toast.error("Aucun paiement valide à annuler");
          return;
        }
        const motif = window.prompt("Motif d'annulation (obligatoire) :");
        if (!motif?.trim()) {
          toast.error("Le motif d'annulation est obligatoire");
          return;
        }
        await annuler(paiement, motif);
        setOverrides((prev) => ({
          ...prev,
          [`${month}:${row.member.id}`]: null,
        }));
        toast.success("Paiement annulé");
        onDataChanged?.();
      } catch (error) {
        console.error(error);
        toast.error("Erreur lors de l'annulation");
      } finally {
        setBusyId(null);
      }
      return;
    }

    if (
      !confirm(
        `Annuler le paiement de ${row.member.firstName} pour ${monthLabel(
          month
        )} ?`
      )
    )
      return;
    setBusyId(row.member.id);
    try {
      const { error } = await supabase
        .from("payments")
        .delete()
        .eq("id", row.paiement.id);
      if (error) throw error;
      setOverrides((prev) => ({
        ...prev,
        [`${month}:${row.member.id}`]: null,
      }));
      setMontants((prev) => {
        const suivant = { ...prev };
        delete suivant[`${month}:${row.member.id}`];
        return suivant;
      });
      toast.success("Paiement annulé");
      onDataChanged?.();
    } catch (error) {
      console.error(error);
      toast.error("Erreur lors de l'annulation");
    } finally {
      setBusyId(null);
    }
  };

  const corrigerPaiement = async (row: LignePaiement, montant: number) => {
    if (!row.paiement) return;
    setBusyId(row.member.id);
    try {
      const { error } = await supabase
        .from("payments")
        .update({ amount: montant })
        .eq("id", row.paiement.id);
      if (error) throw error;
      setMontants((prev) => ({
        ...prev,
        [`${month}:${row.member.id}`]: montant,
      }));
      toast.success(`Montant corrigé : ${euros(montant)}`);
      onDataChanged?.();
    } catch (error) {
      console.error(error);
      toast.error("Impossible de corriger le montant");
    } finally {
      setBusyId(null);
    }
  };

  const paidCount = activeRows.filter(
    (r) => r.paiement && r.reste === 0
  ).length;
  const collected = rows
    .filter((r) => r.paiement)
    .reduce((s, r) => s + Number(r.montantPaye ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-slate-500">Encaissé — {monthLabel(month)}</p>
            <p className="text-2xl font-bold text-emerald-600">{euros(collected)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-slate-500">Élèves à jour</p>
            <p className="text-2xl font-bold text-slate-800">
              {paidCount}/{activeRows.length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-slate-500">Retardataires</p>
            <p className="text-2xl font-bold text-rose-600">
              {lateRows.length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-slate-500">Tarifs</p>
            <p className="text-xs text-slate-600 mt-1">
              Jeudi {euros(getGroupFee("Jeudi", tarifs, month))} · Dimanche{" "}
              {euros(getGroupFee("Dimanche", tarifs, month))} · Nouraniya{" "}
              {euros(getGroupFee("Lundi", tarifs, month))}
            </p>
            {canManageTarifs && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 h-7 px-2 text-xs"
                data-testid="btn-modifier-tarifs-zayed"
                onClick={() => setTarifsOuverts(true)}
              >
                Modifier les tarifs
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 space-y-0">
          <CardTitle className="flex items-center gap-3">
            <Wallet className="h-5 w-5" />
            Cotisations — {monthLabel(month)}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => shiftMonth(-1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm font-semibold w-32 text-center">
              {monthLabel(month)}
            </span>
            <Button variant="outline" size="sm" onClick={() => shiftMonth(1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
            {month !== currentMonth() && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setMonth(currentMonth())}
              >
                Mois actuel
              </Button>
            )}
            <select
              value={groupeFiltre}
              onChange={(event) => setGroupeFiltre(event.target.value)}
              aria-label="Filtrer par groupe"
              className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-700"
            >
              <option value="tous">Tous les groupes</option>
              {groupesDisponibles.map((groupe) => (
                <option key={groupe} value={groupe}>
                  {groupe === "Lundi" ? "Nouraniya" : groupe}
                </option>
              ))}
            </select>
            <select
              value={statutFiltre}
              onChange={(event) => setStatutFiltre(event.target.value)}
              aria-label="Filtrer par statut"
              className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-700"
            >
              <option value="tous">Tous les statuts</option>
              <option value="retard">Retardataires seulement</option>
              <option value="partiel">Partiels seulement</option>
              <option value="paye">Payés seulement</option>
            </select>
            <div className="relative">
              <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                data-testid="recherche-paiements-zayed"
                aria-label="Rechercher un élève"
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher…"
                className="pl-8 w-48"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-slate-500">
                  <th className="py-2 pr-4 font-medium">Élève</th>
                  <th className="py-2 pr-4 font-medium">Groupe</th>
                  <th className="py-2 pr-4 font-medium">Cotisation</th>
                  <th className="py-2 pr-4 font-medium">Statut</th>
                  <th className="py-2 font-medium">Paiement</th>
                </tr>
              </thead>
              <tbody>
                {rowsAffichees.map((row) => {
                  const paid = Boolean(row.paiement);
                  const partiel = paid && row.reste > 0;
                  const isExcluded = row.isExcluded;
                  return (
                    <tr
                      key={row.member.id}
                      className="border-b last:border-0 hover:bg-slate-50"
                    >
                      <td className="py-3 pr-4">
                        <span className="font-medium">
                          {capitalize(row.member.firstName)}
                        </span>{" "}
                        <span className="font-bold uppercase">
                          {row.member.lastName}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant="outline">
                          {row.member.group === "Lundi"
                            ? "Nouraniya"
                            : row.member.group}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 font-semibold">
                        {euros(row.fee)}
                        {paid && row.montantPaye != null && (
                          <span
                            className={`ml-2 text-xs font-normal ${
                              row.montantPaye > row.fee
                                ? "text-emerald-600"
                                : "text-slate-500"
                            }`}
                          >
                            reçu {euros(row.montantPaye)}
                            {row.reste > 0 && (
                              <span className="block text-rose-600">
                                reste dû {euros(row.reste)}
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {isExcluded ? (
                          <Badge
                            variant="outline"
                            className="bg-slate-100 text-slate-600"
                          >
                            Exclu
                          </Badge>
                        ) : partiel ? (
                          <Badge className="bg-amber-100 text-amber-800 border-amber-200">
                            Partiel
                          </Badge>
                        ) : paid ? (
                          <Badge className="bg-emerald-500 text-white">
                            Payé
                          </Badge>
                        ) : (
                          <Badge className="bg-rose-50 text-rose-700 border-rose-200">
                            Retard
                          </Badge>
                        )}
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-1">
                          {isExcluded ? (
                            <button
                              type="button"
                              disabled={busyId === row.member.id}
                              onClick={() => void include(row.member.id)}
                              title="Réintégrer dans la recette et les retardataires"
                              className="h-9 px-3 rounded-xl flex items-center gap-1 border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-xs disabled:opacity-50"
                            >
                              <RotateCcw className="h-4 w-4" />
                              Réintégrer
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={busyId === row.member.id}
                                onClick={() =>
                                  paid
                                    ? unmark(row)
                                    : setPaiementEnCours({
                                        row,
                                        montant: row.fee,
                                        mode: "creer",
                                      })
                                }
                                title={
                                  paid
                                    ? "Annuler le paiement"
                                    : "Encaisser le paiement"
                                }
                                className={`h-9 rounded-xl flex items-center justify-center gap-1 px-2 text-xs border transition-colors disabled:opacity-50 ${
                                  paid
                                    ? "bg-emerald-500 text-white border-emerald-600 hover:bg-emerald-600"
                                    : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                                }`}
                              >
                                <CreditCard className="h-4 w-4" />
                                <span>{paid ? "Annuler" : "Encaisser"}</span>
                              </button>
                              {paid && (
                                <button
                                  type="button"
                                  disabled={busyId === row.member.id}
                                  onClick={() =>
                                    setPaiementEnCours({
                                      row,
                                      montant:
                                        row.reste > 0
                                          ? row.fee
                                          : row.montantPaye ?? row.fee,
                                      mode: "corriger",
                                    })
                                  }
                                  title={partiel ? "Compléter le paiement" : "Corriger le montant reçu"}
                                  className="h-9 rounded-xl flex items-center justify-center gap-1 border border-slate-200 bg-white px-2 text-xs text-slate-500 hover:bg-slate-50 disabled:opacity-50"
                                >
                                  <Pencil className="h-4 w-4" />
                                  <span>{partiel ? "Compléter" : "Corriger"}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyId === row.member.id}
                                onClick={() => void exclude(row.member.id)}
                                title="Ne pas compter cet élève (recette + retardataires)"
                                className="h-9 w-9 rounded-xl flex items-center justify-center border border-slate-200 bg-white text-slate-400 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <EyeOff className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {rowsAffichees.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      Aucun élève
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <DialoguePaiementZayed
        membre={paiementEnCours?.row.member ?? null}
        mois={monthLabel(month)}
        tarif={paiementEnCours?.row.fee ?? 0}
        mode={paiementEnCours?.mode ?? "creer"}
        onClose={() => setPaiementEnCours(null)}
        onValider={async (montant) => {
          if (!paiementEnCours) return;
          if (paiementEnCours.mode === "corriger") {
            await corrigerPaiement(paiementEnCours.row, montant);
          } else {
            await markPaid(paiementEnCours.row, montant);
          }
        }}
      />

      <DialogueTarifsZayed
        open={tarifsOuverts}
        tarifs={tarifs}
        groupes={[...GROUPES_TARIFS]}
        onClose={() => setTarifsOuverts(false)}
        onSave={async (nouveaux) => {
          const partage = await enregistrer(nouveaux);
          toast.success(
            partage
              ? "Tarifs enregistrés"
              : "Tarifs enregistrés localement"
          );
          return partage;
        }}
      />
    </div>
  );
}

export default MonthlyPaymentsTab;
