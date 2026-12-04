import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Download,
  Plus,
  Search,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { Member } from "@/types/member";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  chargerDonneesPaiements,
  situationPour,
  aujourdhuiParis,
} from "./donnees-app";
import type { DonneesPaiements } from "./donnees";
import {
  exporterCsv,
  type EtatEcheance,
  type Paiement,
  type SituationPlan,
  type StatutEleve,
} from "./regles";
import { DialogueAnnulation } from "./DialogueAnnulation";
import { DialoguePlan } from "./DialoguePlan";
import { FenetreEncaissement } from "./FenetreEncaissement";

type Filtre = "tous" | "en_retard" | "a_payer" | "sans_plan" | "solde";

interface LigneEleve {
  member: Member;
  situation: SituationPlan;
  paiements: Paiement[];
}

const STATUTS_ECHEANCE: Record<string, string> = {
  payee: "Payée",
  a_payer: "À payer",
  en_retard: "En retard",
  a_venir: "À venir",
};

const STATUTS: Record<StatutEleve, string> = {
  sans_plan: "Sans plan",
  solde: "Soldé",
  en_retard: "En retard",
  a_payer: "À payer",
  a_jour: "À jour",
};

const FILTRES: { key: Filtre; label: string }[] = [
  { key: "tous", label: "Tous" },
  { key: "en_retard", label: "En retard" },
  { key: "a_payer", label: "À payer" },
  { key: "sans_plan", label: "Sans plan" },
  { key: "solde", label: "Soldés" },
];

const euros = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

const parisYmd = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(iso));

const dateParis = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(iso));

const heureParis = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));

const ordreStatut: Record<StatutEleve, number> = {
  en_retard: 0,
  sans_plan: 1,
  a_payer: 2,
  a_jour: 3,
  solde: 4,
};

const statutPastille = (e: EtatEcheance | undefined): string => {
  if (!e) return "vide";
  return e.statut;
};

interface PanneauEleveProps {
  ligne: LigneEleve | null;
  donnees: DonneesPaiements;
  onClose: () => void;
  onChanged: () => void;
  onPlan: (member: Member) => void;
}

function PanneauEleve({
  ligne,
  donnees,
  onClose,
  onChanged,
  onPlan,
}: PanneauEleveProps) {
  const [annulation, setAnnulation] = useState<Paiement | null>(null);
  const [encaisser, setEncaisser] = useState(false);

  if (!ligne) return null;
  const { member, situation } = ligne;
  const historique = [...ligne.paiements].sort((a, b) =>
    a.payeLe < b.payeLe ? 1 : -1
  );

  return (
    <>
      <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto p-0 sm:max-w-xl"
        >
          <SheetHeader className="border-b p-4 text-left">
            <SheetTitle>
              {member.firstName} {member.lastName}
            </SheetTitle>
            <SheetDescription>
              Reste dû :{" "}
              <span className="text-xl font-bold text-slate-900">
                {euros(situation.resteCents)} €
              </span>
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge
                variant="outline"
                className={
                  situation.statut === "en_retard"
                    ? "border-rose-300 text-rose-700"
                    : "border-slate-300 text-slate-700"
                }
              >
                {STATUTS[situation.statut]}
              </Badge>
              <div className="flex gap-2">
                {situation.echeances.length === 0 ? (
                  <Button size="sm" variant="outline" onClick={() => onPlan(member)}>
                    <Plus className="mr-1 h-4 w-4" />
                    Créer un plan
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => setEncaisser(true)}
                    data-testid="btn-encaisser"
                    disabled={situation.resteCents === 0}
                  >
                    Encaisser
                  </Button>
                )}
              </div>
            </div>

            {situation.echeances.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-700">Échéances</h3>
                {situation.echeances.map((e) => (
                  <div
                    key={e.echeance.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-sm ${
                      e.statut === "en_retard"
                        ? "border-rose-200 bg-rose-50"
                        : e.statut === "payee"
                        ? "border-emerald-200 bg-emerald-50"
                        : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <div>
                      <p className="font-semibold">
                        Échéance {e.echeance.numero} ·{" "}
                        {e.echeance.dateEcheance.slice(0, 7)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {euros(e.echeance.montant * 100)} €
                        {e.partiel ? ` · partiel, reste ${euros(e.resteCents)} €` : ""}
                      </p>
                    </div>
                    <Badge variant="outline">{STATUTS_ECHEANCE[e.statut]}</Badge>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-700">Historique</h3>
              {historique.length === 0 && (
                <p className="text-sm text-slate-400">Aucun paiement.</p>
              )}
              {historique.map((p) => {
                const echeance = situation.echeances.find(
                  (e) => e.echeance.id === p.echeanceId
                );
                const annule = p.statut === "annule";
                return (
                  <div
                    key={p.id}
                    data-testid="ligne-historique"
                    data-statut={p.statut}
                    data-montant={euros(p.montant * 100)}
                    data-motif={p.motif ?? ""}
                    className={`rounded-xl border p-3 text-sm ${
                      annule
                        ? "border-slate-200 bg-slate-50 text-slate-400 line-through"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">
                          {dateParis(p.payeLe)} {heureParis(p.payeLe)} ·{" "}
                          {euros(p.montant * 100)} €
                        </p>
                        <p className="text-xs">
                          {echeance
                            ? `Échéance ${echeance.echeance.numero}`
                            : p.mois
                            ? `Cotisation ${p.mois}`
                            : "Paiement"}
                          {" · "}Encaissé par {p.par ?? "—"}
                        </p>
                        {annule && (
                          <p className="mt-1 text-xs text-slate-500 no-underline">
                            Annulé : {p.motif || "—"} ({p.annulePar ?? "—"})
                          </p>
                        )}
                      </div>
                      {!annule && (
                        <Button
                          size="sm"
                          variant="outline"
                          data-testid="btn-annuler-paiement"
                          onClick={() => setAnnulation(p)}
                        >
                          Annuler
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {encaisser && (
        <FenetreEncaissement
          member={member}
          donnees={donnees}
          onClose={() => setEncaisser(false)}
          onDone={() => {
            onChanged();
            onClose();
          }}
        />
      )}

      <DialogueAnnulation
        paiement={annulation}
        onClose={() => setAnnulation(null)}
        onDone={onChanged}
      />
    </>
  );
}

interface PaiementsAttanzilTabProps {
  members: Member[];
  onDataChanged?: () => void;
}

export function PaiementsAttanzilTab({
  members,
  onDataChanged,
}: PaiementsAttanzilTabProps) {
  const [donnees, setDonnees] = useState<DonneesPaiements | null>(null);
  const [loading, setLoading] = useState(true);
  const [filtre, setFiltre] = useState<Filtre>("tous");
  const [recherche, setRecherche] = useState("");
  const [selection, setSelection] = useState<LigneEleve | null>(null);
  const [planMember, setPlanMember] = useState<Member | null>(null);
  const [periodeExport, setPeriodeExport] = useState<"mois" | "annee" | "tout">(
    "mois"
  );

  const charger = useCallback(async () => {
    setLoading(true);
    try {
      const prochaines = await chargerDonneesPaiements();
      setDonnees(prochaines);
      setSelection((current) => {
        if (!current) return null;
        const situation = situationPour(current.member.id, prochaines);
        return {
          member: current.member,
          situation,
          paiements: prochaines.paiements.filter(
            (p) => p.memberId === current.member.id
          ),
        };
      });
    } catch {
      // donnees.ts affiche le toast.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

  const lignes = useMemo<LigneEleve[]>(() => {
    if (!donnees) return [];
    return members.map((member) => ({
      member,
      situation: situationPour(member.id, donnees),
      paiements: donnees.paiements.filter((p) => p.memberId === member.id),
    }));
  }, [members, donnees]);

  const moisCourant = aujourdhuiParis().slice(0, 7);

  const encaisseMois = useMemo(
    () =>
      (donnees?.paiements ?? [])
        .filter(
          (p) =>
            p.statut === "valide" &&
            parisYmd(p.payeLe).slice(0, 7) === moisCourant
        )
        .reduce((sum, p) => sum + Math.round(p.montant * 100), 0),
    [donnees, moisCourant]
  );

  const resteTotal = lignes.reduce((sum, l) => sum + l.situation.resteCents, 0);
  const retard = lignes.filter((l) => l.situation.statut === "en_retard");
  const retardTotal = retard.reduce((sum, l) => sum + l.situation.retardCents, 0);
  const sansPlan = lignes.filter((l) => l.situation.statut === "sans_plan");

  const filtrees = useMemo(() => {
    const terme = recherche.trim().toLowerCase();
    return lignes
      .filter((l) => {
        if (filtre !== "tous" && l.situation.statut !== filtre) return false;
        if (!terme) return true;
        return `${l.member.firstName} ${l.member.lastName}`
          .toLowerCase()
          .includes(terme);
      })
      .sort((a, b) => {
        const ordre = ordreStatut[a.situation.statut] - ordreStatut[b.situation.statut];
        if (ordre !== 0) return ordre;
        return `${a.member.lastName} ${a.member.firstName}`.localeCompare(
          `${b.member.lastName} ${b.member.firstName}`,
          "fr"
        );
      });
  }, [lignes, filtre, recherche]);

  const exporter = () => {
    if (!donnees) return;
    const membres = new Map(members.map((m) => [m.id, m]));
    const paiements = donnees.paiements
      .filter((p) => {
        if (periodeExport === "tout") return true;
        const iso = p.payeLe.slice(0, 10);
        return periodeExport === "mois"
          ? iso.slice(0, 7) === moisCourant
          : iso.slice(0, 4) === moisCourant.slice(0, 4);
      })
      .map((paiement) => {
        const member = membres.get(paiement.memberId);
        const echeance = donnees.echeances.find(
          (e) => e.id === paiement.echeanceId
        );
        return {
          paiement,
          eleve: member
            ? `${member.firstName} ${member.lastName}`
            : "Élève inconnu",
          groupe: member?.group ?? "",
          objet: echeance
            ? `Échéance ${echeance.numero}`
            : paiement.mois
            ? `Cotisation ${paiement.mois}`
            : "Paiement",
        };
      });
    const csv = exporterCsv(paiements);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = `paiements-${aujourdhuiParis()}.csv`;
    lien.click();
    URL.revokeObjectURL(url);
    toast.success("Export CSV généré");
  };

  const apresEcriture = () => {
    void charger();
    onDataChanged?.();
  };

  if (loading && !donnees) {
    return (
      <div className="py-16 text-center text-sm text-slate-500">
        Chargement des paiements…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Encaissé ce mois</p>
            <p className="mt-1 text-xl font-bold text-emerald-600">
              {euros(encaisseMois)} €
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Reste dû total</p>
            <p className="mt-1 text-xl font-bold text-slate-800">
              {euros(resteTotal)} €
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">En retard</p>
            <p className="mt-1 text-xl font-bold text-rose-600">
              {retard.length} élèves · {euros(retardTotal)} €
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Sans plan</p>
            <p className="mt-1 text-xl font-bold text-slate-700">
              {sansPlan.length}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="h-5 w-5" />
            Paiements des élèves
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                placeholder="Rechercher…"
                className="w-44 pl-8"
              />
            </div>
            <Select
              value={periodeExport}
              onValueChange={(value) =>
                setPeriodeExport(value as "mois" | "annee" | "tout")
              }
            >
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mois">Ce mois</SelectItem>
                <SelectItem value="annee">Cette année</SelectItem>
                <SelectItem value="tout">Tout</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              data-testid="btn-export-csv"
              onClick={exporter}
            >
              <Download className="mr-1 h-4 w-4" />
              Exporter CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1">
            {FILTRES.map((f) => (
              <Button
                key={f.key}
                type="button"
                size="sm"
                variant={filtre === f.key ? "default" : "outline"}
                data-testid={`filtre-${f.key.replace("_", "-")}`}
                onClick={() => setFiltre(f.key)}
              >
                {f.label}
              </Button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-slate-500">
                  <th className="py-2 pr-3 font-medium">Élève</th>
                  <th className="py-2 pr-3 font-medium">Échéances</th>
                  <th className="py-2 pr-3 font-medium">Payé / total</th>
                  <th className="py-2 pr-3 font-medium">Reste dû</th>
                  <th className="py-2 pr-3 font-medium">Statut</th>
                  <th className="py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {filtrees.map((ligne) => {
                  const sans = ligne.situation.statut === "sans_plan";
                  const enRetard = ligne.situation.statut === "en_retard";
                  return (
                    <tr
                      key={ligne.member.id}
                      data-testid="ligne-eleve"
                      data-eleve={`${ligne.member.firstName} ${ligne.member.lastName}`}
                      data-statut={ligne.situation.statut}
                      data-reste={euros(ligne.situation.resteCents)}
                      onClick={() => setSelection(ligne)}
                      className={`cursor-pointer border-b last:border-0 ${
                        enRetard
                          ? "bg-rose-50/70 hover:bg-rose-100/70"
                          : sans
                          ? "border-2 border-dashed border-slate-300 hover:bg-slate-50"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="py-3 pr-3">
                        <p className="font-medium">
                          {ligne.member.firstName}{" "}
                          <span className="font-bold uppercase">
                            {ligne.member.lastName}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500">{ligne.member.group}</p>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex gap-1">
                          {Array.from({ length: 5 }, (_, i) => {
                            const statut = statutPastille(ligne.situation.echeances[i]);
                            return (
                              <span
                                key={i}
                                data-testid="pastille-echeance"
                                data-statut={statut}
                                title={statut}
                                className={`h-3 w-3 rounded-full ${
                                  statut === "payee"
                                    ? "bg-emerald-500"
                                    : statut === "a_payer"
                                    ? "border-2 border-orange-400 bg-white"
                                    : statut === "en_retard"
                                    ? "bg-rose-500"
                                    : "bg-slate-200"
                                }`}
                              />
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-slate-600">
                        {euros(ligne.situation.payeCents)} /{" "}
                        {euros(ligne.situation.totalCents)} €
                      </td>
                      <td className="py-3 pr-3 font-bold text-slate-900">
                        {euros(ligne.situation.resteCents)} €
                      </td>
                      <td className="py-3 pr-3">
                        <Badge
                          variant="outline"
                          className={
                            enRetard
                              ? "border-rose-300 text-rose-700"
                              : ligne.situation.statut === "solde"
                              ? "border-emerald-300 text-emerald-700"
                              : "border-slate-300 text-slate-700"
                          }
                        >
                          {STATUTS[ligne.situation.statut]}
                        </Badge>
                      </td>
                      <td className="py-3 text-right">
                        {sans ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(event) => {
                              event.stopPropagation();
                              setPlanMember(ligne.member);
                            }}
                          >
                            <Plus className="mr-1 h-4 w-4" />
                            Créer un plan
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            data-testid="btn-encaisser"
                            disabled={ligne.situation.resteCents === 0}
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelection(ligne);
                            }}
                          >
                            Encaisser
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filtrees.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-400">
              Aucun élève dans ce filtre.
            </p>
          )}
        </CardContent>
      </Card>

      <PanneauEleve
        ligne={selection}
        donnees={donnees ?? { echeances: [], paiements: [], exclusions: [], auteurs: new Map() }}
        onClose={() => setSelection(null)}
        onChanged={apresEcriture}
        onPlan={(membre) => setPlanMember(membre)}
      />

      {planMember && donnees && (
        <DialoguePlan
          member={planMember}
          echeances={donnees.echeances.filter(
            (e) => e.memberId === planMember.id
          )}
          paiements={donnees.paiements.filter(
            (p) => p.memberId === planMember.id
          )}
          onClose={() => setPlanMember(null)}
          onDone={apresEcriture}
        />
      )}
    </div>
  );
}
