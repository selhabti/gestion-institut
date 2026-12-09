import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Users, TrendingUp, TrendingDown,
  Download, AlertTriangle, CheckCircle, XCircle,
  Clock, Euro, FileSpreadsheet, Target, RefreshCw,
  EyeOff, RotateCcw, CreditCard, ChevronDown, ChevronUp,
} from "lucide-react";
import { professorHoursService } from "@/services/professorHoursService";
import { SessionsTable } from "@/components/professor/SessionsTable";
import { getGroupFee } from "@/lib/fees";
import { usePaymentExclusions } from "@/hooks/usePaymentExclusions";
import { usePaymentTarifs } from "@/hooks/usePaymentTarifs";
import { getCurrentInstitutId, getInstitutGroups } from "@/lib/institutes";
import { formatDateForInput } from "@/utils/dateUtils";
import type { Member } from "@/types/member";
import type { ProfessorSession } from "@/types/professorHours";

const HOURLY_RATE = 30;

const formatDue = (date: string | null): string =>
  date ? new Date(`${date}T00:00:00`).toLocaleDateString("fr-FR") : "—";

const formatPaidAt = (value: string | null | undefined): string =>
  value ? new Date(value).toLocaleDateString("fr-FR") : "—";

const euros = (valeur: number): string =>
  `${valeur.toFixed(2).replace(".", ",")} €`;

interface FinanceTabProps {
  members: Member[];
  onRefresh?: () => void;
  onManagePlans?: () => void;
}

type PlanRow = {
  member: Member;
  plan: NonNullable<Member["paymentPlan"]>;
  total: number;
  paid: number;
  remaining: number;
  overdue: NonNullable<Member["paymentPlan"]>;
  overdueAmount: number;
  oldestDue: string | null;
  daysLate: number;
  nextDue: string | null;
  nextAmount: number | null;
};

export const FinanceTab = ({ members, onRefresh, onManagePlans }: FinanceTabProps) => {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const currentMonthStr = `${currentYear}-${String(currentMonth).padStart(2, "0")}`;
  const isAttanzil = getCurrentInstitutId() === "attanzil";
  const today = formatDateForInput(new Date());

  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [groupeFiltre, setGroupeFiltre] = useState("tous");
  const [resumeOuvert, setResumeOuvert] = useState(false);
  const [professorSessions, setProfessorSessions] = useState<ProfessorSession[]>([]);
  const [sessionsParMois, setSessionsParMois] = useState<
    Record<string, ProfessorSession[]>
  >({});
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingResume, setLoadingResume] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const { excluded, exclude, include } = usePaymentExclusions(selectedMonth);
  const { tarifs } = usePaymentTarifs();
  const groupesDisponibles = getInstitutGroups();

  const moisResume = useMemo(() => {
    const mois = new Set<string>();
    for (let i = 0; i < 12; i += 1) {
      const date = new Date(currentYear, currentMonth - 1 - i, 1);
      mois.add(
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
      );
    }
    for (const membre of members) {
      for (const paiement of membre.payments || []) {
        if (paiement.date) mois.add(paiement.date.slice(0, 7));
      }
    }
    return [...mois].sort((a, b) => b.localeCompare(a));
  }, [members, currentYear, currentMonth]);

  const selYear = parseInt(selectedMonth.split("-")[0]);
  const selMonth = parseInt(selectedMonth.split("-")[1]);

  useEffect(() => {
    const load = async () => {
      setLoadingSessions(true);
      try {
        const sessions = await professorHoursService.getSessionsByMonth(selYear, selMonth);
        setProfessorSessions(sessions);
      } catch {
        setProfessorSessions([]);
      }
      setLoadingSessions(false);
    };
    load();
  }, [selYear, selMonth, refreshKey]);

  useEffect(() => {
    if (!resumeOuvert) {
      setLoadingResume(false);
      return;
    }
    let actif = true;
    const loadResume = async () => {
      setLoadingResume(true);
      const entrees = await Promise.all(
        moisResume.map(async (mois) => {
          const [annee, numeroMois] = mois.split("-").map(Number);
          try {
            const sessions = await professorHoursService.getSessionsByMonth(
              annee,
              numeroMois
            );
            return [mois, sessions] as const;
          } catch {
            return [mois, [] as ProfessorSession[]] as const;
          }
        })
      );
      if (actif) {
        setSessionsParMois(Object.fromEntries(entrees));
        setLoadingResume(false);
      }
    };
    void loadResume();
    return () => {
      actif = false;
    };
  }, [moisResume, refreshKey, resumeOuvert]);

  const financeData = useMemo(() => {
    const membresFiltres = members.filter(
      (m) => groupeFiltre === "tous" || m.group === groupeFiltre
    );
    const activeMembers = membresFiltres.filter((m) => !excluded.has(m.id));
    const excludedMembers = membresFiltres.filter((m) => excluded.has(m.id));
    const totalStudents = activeMembers.length;

    const totalHours = professorSessions
      .filter((s) => s.status !== "cancelled")
      .reduce((sum, s) => sum + s.actualHours, 0);
    const professorCost = totalHours * HOURLY_RATE;

    if (isAttanzil) {
      const allPlanRows: PlanRow[] = activeMembers.map((member) => {
          const plan = member.paymentPlan ?? [];
          const total = plan.reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0
          );
          const paid = plan
            .filter((entry) => entry.paid)
            .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
          const overdue = plan
            .filter(
              (entry) =>
                !entry.paid && entry.due_date && entry.due_date < today
            )
            .sort((a, b) =>
              String(a.due_date ?? "").localeCompare(String(b.due_date ?? ""))
            );
          const upcoming = plan
            .filter(
              (entry) =>
                !entry.paid && entry.due_date && entry.due_date >= today
            )
            .sort((a, b) =>
              String(a.due_date ?? "").localeCompare(String(b.due_date ?? ""))
            );
          const overdueAmount = overdue.reduce(
            (sum, entry) => sum + Number(entry.amount || 0),
            0
          );
          const oldestDue = overdue[0]?.due_date ?? null;
          const daysLate = oldestDue
            ? Math.max(
                0,
                Math.floor(
                  (Date.parse(today) - Date.parse(oldestDue)) / 86_400_000
                )
              )
            : 0;

          return {
            member,
            plan,
            total,
            paid,
            remaining: Math.max(0, total - paid),
            overdue,
            overdueAmount,
            oldestDue,
            daysLate,
            nextDue: upcoming[0]?.due_date ?? null,
            nextAmount: upcoming[0]?.amount ?? null,
          };
        });

      const planRows = allPlanRows.filter((row) => row.plan.length > 0);
      const latePlans: PlanRow[] = planRows
        .filter((row) => row.overdue.length > 0)
        .sort(
          (a, b) =>
            b.daysLate - a.daysLate ||
            a.member.lastName.localeCompare(b.member.lastName)
        );
      const plansCount = planRows.length;
      const sansPlanCount = allPlanRows.filter(
        (row) => row.plan.length === 0
      ).length;
      const soldesCount = planRows.filter(
        (row) => row.total > 0 && row.paid >= row.total
      ).length;
      const expectedRevenue = planRows.reduce(
        (sum, row) => sum + row.total,
        0
      );
      const collectedRevenue = planRows.reduce(
        (sum, row) => sum + row.paid,
        0
      );
      const netMargin = collectedRevenue - professorCost;
      const projectedMargin = expectedRevenue - professorCost;

      return {
        totalStudents,
        paidCount: soldesCount,
        latePayers: [] as Member[],
        latePlans,
        planRows,
        allPlanRows,
        plansCount,
        sansPlanCount,
        soldesCount,
        excludedMembers,
        expectedRevenue,
        collectedRevenue,
        totalHours,
        professorCost,
        netMargin,
        projectedMargin,
        recoverable: projectedMargin >= 0,
      };
    }

    const paymentsThisMonth = membresFiltres.flatMap((m) =>
      (m.payments || []).filter((p) => p.date && p.date.startsWith(selectedMonth))
    );
    const paiementsParMembre = new Map<string, number>();
    for (const membre of activeMembers) {
      const recu = (membre.payments || [])
        .filter((p) => p.date && p.date.startsWith(selectedMonth))
        .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
      paiementsParMembre.set(membre.id, recu);
    }
    const paiementComplet = activeMembers.filter((m) => {
      const recu = paiementsParMembre.get(m.id) ?? 0;
      return recu >= getGroupFee(m.group, tarifs, selectedMonth);
    });
    const paidCount = paiementComplet.length;
    const latePayers = activeMembers.filter((m) => {
      const recu = paiementsParMembre.get(m.id) ?? 0;
      return recu < getGroupFee(m.group, tarifs, selectedMonth);
    });
    const expectedRevenue = activeMembers.reduce(
      (sum, m) => sum + getGroupFee(m.group, tarifs, selectedMonth),
      0
    );
    const collectedRevenue = paymentsThisMonth.reduce(
      (sum, p) => sum + Number(p.amount ?? 0),
      0
    );
    const netMargin = collectedRevenue - professorCost;
    const projectedMargin = expectedRevenue - professorCost;

    return {
      totalStudents,
      paidCount,
      latePayers,
      latePlans: [] as PlanRow[],
      planRows: [] as PlanRow[],
      allPlanRows: [] as PlanRow[],
      plansCount: 0,
      sansPlanCount: 0,
      soldesCount: 0,
      excludedMembers,
      expectedRevenue,
      collectedRevenue,
      totalHours,
      professorCost,
      netMargin,
      projectedMargin,
      recoverable: projectedMargin >= 0,
    };
  }, [
    members,
    selectedMonth,
    groupeFiltre,
    professorSessions,
    excluded,
    tarifs,
    isAttanzil,
    today,
  ]);

  const resumeMensuel = useMemo(
    () =>
      moisResume.map((mois) => {
        const collecte = members.reduce((sum, membre) => {
          const paiements = (membre.payments || []).filter(
            (p) => p.date?.slice(0, 7) === mois
          );
          return (
            sum +
            paiements.reduce(
              (total, paiement) => total + Number(paiement.amount ?? 0),
              0
            )
          );
        }, 0);

        const sessions = sessionsParMois[mois] ?? [];
        const heures = sessions
          .filter((session) => session.status !== "cancelled")
          .reduce((sum, session) => sum + session.actualHours, 0);

        return {
          mois,
          collecte,
          heures,
          coutProf: heures * HOURLY_RATE,
          reste: collecte - heures * HOURLY_RATE,
        };
      }),
    [moisResume, members, sessionsParMois]
  );

  const resumeAffiche = resumeMensuel.filter(
    (ligne) =>
      ligne.mois >= "2026-10" &&
      (ligne.mois === currentMonthStr ||
        ligne.collecte !== 0 ||
        ligne.heures !== 0)
  );

  const monthLabel = new Date(selYear, selMonth - 1).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });

  const handleMonthChange = (delta: number) => {
    const d = new Date(selYear, selMonth - 1 + delta, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const exportCSV = () => {
    const rows = isAttanzil
      ? [
          [
            "Nom",
            "Prénom",
            "Groupe",
            "Total plan",
            "Payé",
            "Reste",
            "Échéances en retard",
            "Montant retard",
            "Prochaine échéance",
            "Statut",
          ],
          ...financeData.planRows.map((row) => [
            row.member.lastName,
            row.member.firstName,
            row.member.group,
            `${row.total}`,
            `${row.paid}`,
            `${row.remaining}`,
            row.overdue
              .map((entry) => `${entry.number} (${entry.due_date ?? ""})`)
              .join(" | "),
            `${row.overdueAmount}`,
            row.nextDue ?? "",
            row.remaining <= 0
              ? "Payé"
              : row.overdue.length > 0
              ? "En retard"
              : "En cours",
          ]),
        ]
      : [
          ["Nom", "Prénom", "Groupe", "Ville", "Paiement", "Montant"],
          ...members.map((m) => {
            const payment = (m.payments || []).find((p) => p.date?.startsWith(selectedMonth));
            return [
              m.lastName,
              m.firstName,
              m.group,
              m.city || "",
              payment ? "Payé" : "En attente",
              payment ? `${payment.amount ?? 0}€` : "0€",
            ];
          }),
        ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const BOM = "\uFEFF";
    const blob = new Blob([BOM + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = isAttanzil
      ? `plans-paiement-${selectedMonth}.csv`
      : `cotisations-${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportProfessorCSV = () => {
    const rows = [
      ["Date", "Début", "Fin", "Heures", "Statut", "Notes"],
      ...professorSessions.map((s) => [
        s.date,
        s.startTime,
        s.endTime,
        s.actualHours.toString(),
        s.status === "completed" ? "Effectué" : "Annulé",
        s.notes || "",
      ]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const BOM = "\uFEFF";
    const blob = new Blob([BOM + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `professeur-${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const planTableRows = useMemo(() => {
    const rank = (row: PlanRow) =>
      row.plan.length === 0
        ? 3
        : row.overdue.length > 0
        ? 0
        : row.remaining > 0
        ? 1
        : 2;
    return [...financeData.allPlanRows].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        b.daysLate - a.daysLate ||
        a.member.lastName.localeCompare(b.member.lastName)
    );
  }, [financeData.allPlanRows]);

  const enCoursCount = financeData.planRows.filter(
    (row) => row.overdue.length === 0 && row.remaining > 0
  ).length;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            <Euro className="h-6 w-6 text-emerald-600" />
            {isAttanzil
              ? "Finances - Plans de paiement"
              : "Finances - Gestion des cotisations"}
          </CardTitle>
          <CardDescription>
            {isAttanzil
              ? `Plans convenus (${150}€ en 1 à 5 échéances, ex. 30€/mois) et coût professeur à ${HOURLY_RATE}€/h`
              : `Cotisations — Jeudi ${getGroupFee("Jeudi", tarifs, selectedMonth)} € · Dimanche ${getGroupFee("Dimanche", tarifs, selectedMonth)} € · Nouraniya ${getGroupFee("Lundi", tarifs, selectedMonth)} € — coût professeur à ${HOURLY_RATE} €/h` }
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => handleMonthChange(-1)}>
            ←
          </Button>
          <span className="font-semibold text-lg min-w-[180px] text-center capitalize">
            {monthLabel}
          </span>
          <Button variant="outline" size="sm" onClick={() => handleMonthChange(1)}>
            →
          </Button>
        </div>
        <div className="flex gap-2">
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
          <Button variant="outline" size="sm" onClick={() => onRefresh?.()}>
            <RefreshCw className="h-4 w-4 mr-1" />
            Rafraîchir
          </Button>
          <Button variant="outline" size="sm" onClick={exportCSV}>
            <Download className="h-4 w-4 mr-1" />
            {isAttanzil ? "Plans CSV" : "Cotisations CSV"}
          </Button>
          <Button variant="outline" size="sm" onClick={exportProfessorCSV}>
            <FileSpreadsheet className="h-4 w-4 mr-1" />
            Professeur CSV
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-2 text-blue-600 mb-2">
              <Users className="h-5 w-5" />
              <span className="text-sm font-medium">Revenu attendu</span>
            </div>
            <p className="text-3xl font-bold text-blue-700">
              {financeData.expectedRevenue}€
            </p>
            <p className="text-sm text-slate-500 mt-1">
              {isAttanzil
                ? `${financeData.plansCount} plan(s) / ${financeData.totalStudents} élève(s)`
                : `${financeData.totalStudents} élèves actifs`}
              {financeData.excludedMembers.length > 0
                ? ` • ${financeData.excludedMembers.length} exclu(s)`
                : ""}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-2 text-emerald-600 mb-2">
              <TrendingUp className="h-5 w-5" />
              <span className="text-sm font-medium">Revenu collecté</span>
            </div>
            <p className="text-3xl font-bold text-emerald-700">
              {financeData.collectedRevenue}€
            </p>
            <p className="text-sm text-slate-500 mt-1">
              {isAttanzil
                ? `${financeData.soldesCount}/${financeData.plansCount} plan(s) payé(s)`
                : `${financeData.paidCount}/${financeData.totalStudents} payé`}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-2 text-orange-600 mb-2">
              <Clock className="h-5 w-5" />
              <span className="text-sm font-medium">Coût professeur</span>
            </div>
            <p className="text-3xl font-bold text-orange-700">
              {financeData.professorCost}€
            </p>
            <p className="text-sm text-slate-500 mt-1">
              {financeData.totalHours}h × {HOURLY_RATE}€
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center gap-2 text-indigo-600 mb-2">
              <TrendingDown className="h-5 w-5" />
              <span className="text-sm font-medium">Marge nette</span>
            </div>
            <p className={`text-3xl font-bold ${financeData.netMargin >= 0 ? "text-emerald-700" : "text-red-700"}`}>
              {financeData.netMargin >= 0 ? "+" : ""}{financeData.netMargin}€
            </p>
            <p className="text-sm text-slate-500 mt-1">
              Collecté - Coût professeur
            </p>
          </CardContent>
        </Card>

        <Card
          className={
            financeData.recoverable ? "border-emerald-200" : "border-red-200"
          }
        >
          <CardContent className="p-6">
            <div
              className={`flex items-center gap-2 mb-2 ${
                financeData.recoverable ? "text-emerald-600" : "text-red-600"
              }`}
            >
              <Target className="h-5 w-5" />
              <span className="text-sm font-medium">Si tout payé</span>
            </div>
            <p
              className={`text-3xl font-bold ${
                financeData.recoverable ? "text-emerald-700" : "text-red-700"
              }`}
            >
              {financeData.projectedMargin >= 0 ? "+" : ""}
              {financeData.projectedMargin}€
            </p>
            <p
              className={`text-sm mt-1 font-medium ${
                financeData.recoverable ? "text-emerald-600" : "text-red-600"
              }`}
            >
              {financeData.recoverable
                ? "Frais prof recouvrables"
                : "Frais prof NON recouvrables"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
              Synthèse mensuelle
            </CardTitle>
            <CardDescription>
              Depuis octobre 2026 — collecte réelle, coût du professeur et
              reste de chaque mois (collecte − coût professeur).
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="btn-synthese-mensuelle"
            onClick={() => setResumeOuvert((ouvert) => !ouvert)}
          >
            {resumeOuvert ? (
              <ChevronUp className="h-4 w-4 mr-1" />
            ) : (
              <ChevronDown className="h-4 w-4 mr-1" />
            )}
            {resumeOuvert ? "Masquer" : "Afficher"}
          </Button>
        </CardHeader>
        {resumeOuvert && (
        <CardContent>
          {loadingResume ? (
            <p className="py-4 text-sm text-slate-500">Chargement…</p>
          ) : resumeAffiche.length === 0 ? (
            <p className="py-4 text-sm text-slate-500">
              Aucune donnée mensuelle disponible.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table
                className="w-full min-w-[620px] text-sm"
                data-testid="synthese-mensuelle"
              >
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="pb-3 pr-4 font-medium">Mois</th>
                    <th className="pb-3 pr-4 font-medium">Collecté</th>
                    <th className="pb-3 pr-4 font-medium">Coût professeur</th>
                    <th className="pb-3 font-medium">Reste</th>
                  </tr>
                </thead>
                <tbody>
                  {resumeAffiche.map((ligne) => {
                    const label = new Date(
                      `${ligne.mois}-01T00:00:00`
                    ).toLocaleDateString("fr-FR", {
                      month: "long",
                      year: "numeric",
                    });
                    return (
                      <tr
                        key={ligne.mois}
                        className="border-b last:border-0 hover:bg-slate-50"
                      >
                        <td className="py-3 pr-4 font-medium capitalize">
                          {label}
                        </td>
                        <td className="py-3 pr-4 text-emerald-700">
                          {euros(ligne.collecte)}
                        </td>
                        <td className="py-3 pr-4 text-slate-700">
                          {euros(ligne.coutProf)}
                          <span className="ml-1 text-xs text-slate-400">
                            ({ligne.heures}h)
                          </span>
                        </td>
                        <td
                          className={`py-3 font-semibold ${
                            ligne.reste >= 0 ? "text-emerald-700" : "text-red-700"
                          }`}
                        >
                          {ligne.reste >= 0 ? "+" : ""}
                          {euros(ligne.reste)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
        )}
      </Card>

      {isAttanzil ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Plans de paiement - échéances et retards
            </CardTitle>
            <CardDescription>
              {financeData.plansCount} plan(s) · {financeData.latePlans.length}{" "}
              en retard · {enCoursCount} en cours · {financeData.soldesCount}{" "}
              payé(s) · {financeData.sansPlanCount} sans plan
            </CardDescription>
          </CardHeader>
          <CardContent>
            {financeData.allPlanRows.length === 0 ? (
              <div className="text-center py-8 text-slate-500">
                <p className="font-semibold">
                  Aucun plan de paiement configuré.
                </p>
                <p className="text-sm mt-1">
                  Créez les plans (150€ en 1 à 5 échéances) depuis Paiements.
                </p>
                <Button
                  className="mt-4"
                  variant="outline"
                  onClick={() => onManagePlans?.()}
                >
                  <CreditCard className="h-4 w-4 mr-1" />
                  Gérer les plans
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500">
                      <th className="pb-3 pr-4 font-medium">Élève</th>
                      <th className="pb-3 pr-4 font-medium">Plan</th>
                      <th className="pb-3 pr-4 font-medium">Statut</th>
                      <th className="pb-3 pr-4 font-medium">Échéance</th>
                      <th className="pb-3 pr-4 font-medium">Encaissé le</th>
                      <th className="pb-3 pr-4 font-medium">Reste</th>
                      <th className="pb-3 pl-4 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {planTableRows.map((row) => {
                      const currentEntry = row.plan.find(
                        (entry) =>
                          entry.due_date?.slice(0, 7) === today.slice(0, 7)
                      );
                      const nextUnpaid =
                        [...row.plan]
                          .filter((entry) => !entry.paid)
                          .sort((a, b) => {
                            const dateA = a.due_date ?? "";
                            const dateB = b.due_date ?? "";
                            return (
                              dateA.localeCompare(dateB) || a.number - b.number
                            );
                          })[0] ?? null;
                      const monthEntry = currentEntry ?? nextUnpaid;
                      const paidEntries = row.plan
                        .filter((entry) => entry.paid)
                        .sort((a, b) =>
                          String(a.paid_at ?? "").localeCompare(
                            String(b.paid_at ?? "")
                          )
                        );
                      const paidEntry = currentEntry?.paid
                        ? currentEntry
                        : paidEntries[paidEntries.length - 1] ?? null;
                      const statut =
                        row.plan.length === 0
                          ? "Sans plan"
                          : row.overdue.length > 0
                          ? "En retard"
                          : row.remaining <= 0
                          ? "Payé"
                          : currentEntry?.paid
                          ? "Payé"
                          : "En attente";
                      const statutClass =
                        statut === "Sans plan"
                          ? "bg-slate-100 text-slate-600 border-slate-200"
                          : statut === "En retard"
                          ? "bg-rose-100 text-rose-700 border-rose-200"
                          : statut === "Payé"
                          ? "bg-emerald-100 text-emerald-700 border-emerald-200"
                          : "bg-amber-100 text-amber-800 border-amber-200";
                      const rowClass =
                        statut === "En retard"
                          ? "bg-rose-50 hover:bg-rose-100/70"
                          : statut === "Payé"
                          ? "bg-emerald-50 hover:bg-emerald-100/70"
                          : statut === "En attente"
                          ? "bg-amber-50/60 hover:bg-amber-100/60"
                          : "hover:bg-slate-50";
                      return (
                        <tr
                          key={row.member.id}
                          className={`align-top border-b last:border-0 ${rowClass}`}
                        >
                          <td className="py-4 pr-4">
                            <p className="font-semibold uppercase text-slate-900">
                              {row.member.lastName}
                            </p>
                            <p className="text-sm text-slate-600">
                              {row.member.firstName}
                            </p>
                            <Badge variant="outline" className="mt-1">
                              {row.member.group}
                            </Badge>
                          </td>
                          <td className="py-4 pr-4">
                            {row.plan.length === 0 ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <>
                                <p className="font-semibold">
                                  {row.paid}€ / {row.total}€
                                </p>
                                <p className="text-xs text-slate-500">
                                  {row.plan.length} échéance
                                  {row.plan.length > 1 ? "s" : ""}
                                </p>
                              </>
                            )}
                          </td>
                          <td className="py-4 pr-4">
                            <Badge className={statutClass}>{statut}</Badge>
                            {statut === "En retard" && (
                              <p className="mt-1 text-[11px] font-semibold text-rose-600">
                                À relancer
                              </p>
                            )}
                            {row.overdue.length > 0 && (
                              <>
                                <p className="mt-1 text-[11px] font-semibold text-rose-700">
                                  {row.overdue.length} éch. ·{" "}
                                  {row.overdueAmount}€
                                </p>
                                <p className="text-[11px] text-rose-600">
                                  n°
                                  {row.overdue
                                    .map((entry) => entry.number)
                                    .join(", ")}{" "}
                                  — {formatDue(row.oldestDue)} · {row.daysLate} j
                                </p>
                              </>
                            )}
                          </td>
                          <td className="py-4 pr-4">
                            {monthEntry ? (
                              <>
                                <p className="font-semibold">
                                  {monthEntry.amount}€
                                </p>
                                <p className="text-xs text-slate-500">
                                  {monthEntry.due_date
                                    ? formatDue(monthEntry.due_date)
                                    : "Ce mois · date à définir"}
                                </p>
                              </>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-4 pr-4">
                            {paidEntry ? (
                              <>
                                <p className="text-sm font-medium">
                                  {formatPaidAt(paidEntry.paid_at)}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {paidEntry === currentEntry
                                    ? "Ce mois"
                                    : "Dernier"}{" "}
                                  · n°{paidEntry.number} · {paidEntry.amount}€
                                </p>
                              </>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-4 pr-4 font-semibold">
                            {row.plan.length === 0
                              ? "—"
                              : `${row.remaining}€`}
                          </td>
                          <td className="py-4 pl-4">
                            <div className="flex flex-wrap items-center gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onManagePlans?.()}
                              >
                                <CreditCard className="h-4 w-4 mr-1" />
                                Gérer
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-slate-600"
                                onClick={() => void exclude(row.member.id)}
                                title="Ne pas compter cet élève dans la recette ni les retardataires"
                              >
                                <EyeOff className="h-4 w-4 mr-1" />
                                Exclure
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Retardataires - {monthLabel}
            </CardTitle>
            <CardDescription>
              {financeData.latePayers.length} élève
              {financeData.latePayers.length > 1 ? "s" : ""} n{"'"}ont pas encore payé
            </CardDescription>
          </CardHeader>
          <CardContent>
            {financeData.latePayers.length === 0 ? (
              <div className="text-center py-8 text-emerald-600">
                <CheckCircle className="h-12 w-12 mx-auto mb-3" />
                <p className="font-semibold">Tous les élèves ont payé !</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-slate-500">
                      <th className="pb-3 font-medium">Nom</th>
                      <th className="pb-3 font-medium">Prénom</th>
                      <th className="pb-3 font-medium">Groupe</th>
                      <th className="pb-3 font-medium">Cotisation</th>
                      <th className="pb-3 font-medium">Ville</th>
                      <th className="pb-3 font-medium">Statut</th>
                      <th className="pb-3 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {financeData.latePayers.map((m) => (
                      <tr key={m.id} className="border-b last:border-0 hover:bg-slate-50">
                        <td className="py-3 font-medium uppercase">{m.lastName}</td>
                        <td className="py-3 uppercase">{m.firstName}</td>
                        <td className="py-3">
                          <Badge variant="outline">{m.group}</Badge>
                        </td>
                        <td className="py-3 font-semibold">
                          {getGroupFee(m.group, tarifs, selectedMonth)}€
                        </td>
                        <td className="py-3 text-slate-500">{m.city || "—"}</td>
                        <td className="py-3">
                          <Badge className="bg-red-100 text-red-700 border-red-200">
                            <XCircle className="h-3 w-3 mr-1" />
                            En attente
                          </Badge>
                        </td>
                        <td className="py-3">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-slate-600"
                            onClick={() => void exclude(m.id)}
                            title="Ne pas compter cet élève dans la recette ni les retardataires"
                          >
                            <EyeOff className="h-4 w-4 mr-1" />
                            Exclure
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {financeData.excludedMembers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <EyeOff className="h-5 w-5 text-slate-500" />
              Exclus de la recette — {monthLabel}
            </CardTitle>
            <CardDescription>
              Ces élèves ne sont pas comptés dans le revenu attendu ni dans les
              retardataires. Un paiement déjà encaissé reste dans le collecté.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {financeData.excludedMembers.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 p-3"
                >
                  <div className="text-sm">
                    <span className="font-medium uppercase">{m.lastName}</span>{" "}
                    {m.firstName} •{" "}
                    <Badge variant="outline">{m.group}</Badge>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void include(m.id)}
                  >
                    <RotateCcw className="h-4 w-4 mr-1" />
                    Réintégrer
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <SessionsTable onChanged={() => setRefreshKey((k) => k + 1)} />
    </div>
  );
};
