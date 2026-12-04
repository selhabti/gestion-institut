import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { 
  Calendar, 
  Users, 
  Settings, 
  Trash2, 
  Edit, 
  Plus,
  School,
  AlertTriangle,
  CalendarDays,
  CheckCircle,
  XCircle,
  Umbrella,
  Shield,
  Briefcase,
  Euro,
  Archive,
  RotateCcw,
  UserPlus,
  Wallet,
  Copy
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { toast } from "sonner";
import { motion } from "framer-motion";
import type { Event, EventType, EventFormData } from "@/types/event";
import { useEvents } from "@/hooks/useEvents";
import { FinanceTab } from "./FinanceTab";
import { CashRegisterTab } from "./CashRegisterTab";
import { RegistrationForm } from "@/components/members";
import { useStaff, type AppRole } from "@/hooks/useStaff";
import { getCurrentInstitutId, getInstitutGroups } from "@/lib/institutes";
import { PaiementsAttanzilGate } from "@/features/paiements/PaiementsAttanzilGate";
import { MonthlyPaymentsTab } from "./MonthlyPaymentsTab";
import type { Member, GroupType } from "@/types/member";

interface AdminTabProps {
  user: any;
  shareMode: boolean;
  members: Member[];
  onRestoreMember?: (memberId: string) => void;
  archivedMembers?: Member[];
  loadingArchived?: boolean;
  onLoadArchived?: () => void;
  onDataChanged?: () => void;
  onAddMember?: (
    firstName: string,
    lastName: string,
    city: string,
    phone: string,
    email: string,
    primaryGroup: GroupType,
    secondaryGroups?: GroupType[]
  ) => Promise<void>;
}

export const AdminTab = ({ user, shareMode, members, onRestoreMember, archivedMembers, loadingArchived, onLoadArchived, onAddMember, onDataChanged }: AdminTabProps) => {
  const [adminSubTab, setAdminSubTab] = useState<"events" | "finance" | "cash" | "registration" | "staff" | "paiements">("events");
  const { staff, loading: staffLoading, isSuperAdmin, updateRole, updatePermissions, removeStaff } = useStaff();
  const isAttanzil = getCurrentInstitutId() === "attanzil";
  const institutGroups = getInstitutGroups();

  useEffect(() => {
    if ((adminSubTab === "events" || adminSubTab === "cash") && archivedMembers === undefined && onLoadArchived) {
      onLoadArchived();
    }
  }, [adminSubTab, archivedMembers, onLoadArchived]);
  const { events, loading, createEvent, updateEvent, deleteEvent } = useEvents();
  const [showForm, setShowForm] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  
  const [formData, setFormData] = useState<EventFormData>({
    title: "",
    description: "",
    event_type: "vacation",
    start_date: new Date().toISOString().split('T')[0],
    end_date: new Date().toISOString().split('T')[0],
    groups: [],
    exclude_from_stats: true,
    requires_attendance: false,
  });

  // Reset form when editing event changes
  useEffect(() => {
    if (editingEvent) {
      setFormData({
        title: editingEvent.title,
        description: editingEvent.description || '',
        event_type: editingEvent.event_type,
        start_date: editingEvent.start_date,
        end_date: editingEvent.end_date,
        groups: (editingEvent.groups || []).filter((group) =>
          institutGroups.some((allowed) => allowed === group)
        ),
        exclude_from_stats: editingEvent.exclude_from_stats,
        requires_attendance: editingEvent.requires_attendance,
      });
      setShowForm(true);
    }
  }, [editingEvent]);

  // Submit form
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validation
    if (!formData.title.trim()) {
      toast.error("Le titre de l'événement est requis");
      return;
    }

    if (!formData.start_date || !formData.end_date) {
      toast.error("Les dates sont requises");
      return;
    }

    if (new Date(formData.start_date) > new Date(formData.end_date)) {
      toast.error("La date de fin doit être après la date de début");
      return;
    }

    try {
      if (editingEvent && user) {
        await updateEvent(editingEvent.id, formData);
        toast.success('Événement mis à jour');
      } else if (user) {
        await createEvent(formData, user.id);
        toast.success('Événement créé');
      } else {
        toast.error("Vous devez être connecté");
        return;
      }

      resetForm();
    } catch (error) {
      console.error('❌ Erreur:', error);
      toast.error('Erreur lors de la sauvegarde');
    }
  };

  // Delete event
  const handleDelete = async (id: string) => {
    if (!confirm('Supprimer cet événement ?')) return;

    try {
      await deleteEvent(id);
      toast.success('Événement supprimé');
    } catch (error) {
      console.error('❌ Erreur suppression:', error);
      toast.error('Erreur de suppression');
    }
  };

  // Année scolaire d'une date (septembre → août)
  const schoolYearLabel = (dateStr: string): string => {
    const y = Number((dateStr || "").slice(0, 4));
    const m = Number((dateStr || "").slice(5, 7));
    return m >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
  };

  // Duplique un événement pour l'année suivante (dates + titre décalés d'un an)
  const duplicateToNextYear = async (event: Event) => {
    const shift = (d: string): string => {
      const [y, m, day] = d.split("-").map(Number);
      const maxDay = new Date(y + 1, m, 0).getDate();
      return `${y + 1}-${String(m).padStart(2, "0")}-${String(
        Math.min(day, maxDay)
      ).padStart(2, "0")}`;
    };

    const hasYear = /\b20\d{2}\b/.test(event.title);
    const nextTitle = hasYear
      ? event.title.replace(/\b(20\d{2})\b/g, (mm) => String(Number(mm) + 1))
      : `${event.title} ${Number(event.end_date.slice(0, 4)) + 1}`;

    try {
      await createEvent(
        {
          title: nextTitle,
          description: event.description || "",
          event_type: event.event_type,
          start_date: shift(event.start_date),
          end_date: shift(event.end_date),
          groups: (event.groups || []).filter((group) =>
          institutGroups.some((allowed) => allowed === group)
        ),
          exclude_from_stats: event.exclude_from_stats,
          requires_attendance: event.requires_attendance,
        },
        user?.id ?? ""
      );
      toast.success(`Événement dupliqué : ${nextTitle}`);
    } catch (error) {
      console.error("❌ Erreur duplication:", error);
      toast.error("Erreur lors de la duplication");
    }
  };

  const resetForm = () => {
    setFormData({
      title: "",
      description: "",
      event_type: "vacation",
      start_date: new Date().toISOString().split('T')[0],
      end_date: new Date().toISOString().split('T')[0],
      groups: [],
      exclude_from_stats: true,
      requires_attendance: false,
    });
    setEditingEvent(null);
    setShowForm(false);
  };

  const eventTypeIcons = {
    vacation: Umbrella,
    seminar: School,
    holiday: CalendarDays,
    special_session: Briefcase, // Utiliser Briefcase pour special_session
    maintenance: Shield, // Utiliser Shield pour maintenance
  };

  const eventTypeColors = {
    vacation: "bg-blue-100 text-blue-800 border-blue-200",
    seminar: "bg-purple-100 text-purple-800 border-purple-200",
    holiday: "bg-green-100 text-green-800 border-green-200",
    special_session: "bg-amber-100 text-amber-800 border-amber-200",
    maintenance: "bg-red-100 text-red-800 border-red-200",
  };

  const eventTypeLabels = {
    vacation: "Vacances",
    seminar: "Séminaire",
    holiday: "Jour férié",
    special_session: "Session spéciale",
    maintenance: "Maintenance",
  };

  // Vérifiez que votre table events existe et a les bonnes colonnes
  const vacationCount = events.filter(e => e.event_type === 'vacation').length;
  const seminarCount = events.filter(e => e.event_type === 'seminar').length;
  const holidayCount = events.filter(e => e.event_type === 'holiday').length;
  const specialSessionCount = events.filter(e => e.event_type === 'special_session').length;

  return (
    <div className="space-y-6">
      {/* Sous-navigation Admin */}
      <div className="flex flex-wrap gap-2 bg-white rounded-2xl border border-slate-200/70 shadow-sm p-2">
        <button
          onClick={() => setAdminSubTab("registration")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium transition-colors ${
            adminSubTab === "registration"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <UserPlus className="h-4 w-4" />
          Inscription
        </button>
        <button
          onClick={() => setAdminSubTab("paiements")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium transition-colors ${
            adminSubTab === "paiements"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Wallet className="h-4 w-4" />
          Paiements
        </button>
        <button
          onClick={() => setAdminSubTab("cash")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium transition-colors ${
            adminSubTab === "cash"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Euro className="h-4 w-4" />
          Encaissements
        </button>
        <button
          onClick={() => setAdminSubTab("finance")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium transition-colors ${
            adminSubTab === "finance"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Euro className="h-4 w-4" />
          Finances
        </button>
        <button
          onClick={() => setAdminSubTab("events")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium transition-colors ${
            adminSubTab === "events"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Calendar className="h-4 w-4" />
          Événements
        </button>
        <button
          onClick={() => setAdminSubTab("staff")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium transition-colors ${
            adminSubTab === "staff"
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Shield className="h-4 w-4" />
          Équipe
        </button>
      </div>

      {adminSubTab === "paiements" ? (
        isAttanzil ? (
          <PaiementsAttanzilGate
            members={members}
            onDataChanged={onDataChanged}
          />
        ) : (
          <MonthlyPaymentsTab members={members} onDataChanged={onDataChanged} />
        )
      ) : adminSubTab === "finance" ? (
        <FinanceTab
          members={members}
          onRefresh={onDataChanged}
          onManagePlans={() => setAdminSubTab("paiements")}
        />
      ) : adminSubTab === "cash" ? (
        <CashRegisterTab members={members} />
      ) : adminSubTab === "registration" ? (
        shareMode ? (
          <Card>
            <CardContent className="p-8 text-center">
              <Settings className="h-16 w-16 mx-auto mb-4 text-orange-500" />
              <h3 className="text-xl font-semibold text-slate-900 mb-2">
                Accès restreint
              </h3>
              <p className="text-slate-600 mb-4">
                L'inscription n'est pas disponible en mode partage.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="py-4">
            <RegistrationForm
              title="Inscription Élève"
              description="Ajoutez un nouvel élève à l'institut"
              submitLabel="Ajouter l'élève"
              onSubmit={async (data) => {
                if (!onAddMember) {
                  toast.error("Fonction d'ajout indisponible");
                  throw new Error("onAddMember manquant");
                }
                await onAddMember(
                  data.firstName,
                  data.lastName,
                  data.city,
                  data.phone,
                  data.email,
                  data.group,
                  data.secondaryGroups
                );
                toast.success(
                  `${data.firstName} ${data.lastName} ajouté avec succès`
                );
              }}
            />
          </div>
        )
      ) : adminSubTab === "staff" ? (
        !isSuperAdmin ? (
          <Card>
            <CardContent className="p-8 text-center">
              <Shield className="h-16 w-16 mx-auto mb-4 text-orange-500" />
              <h3 className="text-xl font-semibold text-slate-900 mb-2">
                Accès restreint
              </h3>
              <p className="text-slate-600">
                Seul le super administrateur peut gérer les comptes.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-5 w-5" />
                Équipe
              </CardTitle>
              <CardDescription>
                Comptes et rôles du staff. Le super administrateur gère les
                comptes ; les gestionnaires ont accès à tout le reste.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                Pour ajouter un compte : créez l'utilisateur dans la console Neon
                (projet → Auth), puis attribuez-lui un rôle et ses droits ici.
                Les rôles Gestionnaire / Super admin disposent de tous les
                droits.
              </div>

              {staffLoading ? (
                <div className="text-center py-8 text-slate-500">
                  Chargement…
                </div>
              ) : staff.length === 0 ? (
                <div className="text-center py-8 text-slate-500">
                  <Users className="h-12 w-12 mx-auto mb-3 text-slate-300" />
                  <p>Aucun compte pour le moment.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-slate-500">
                        <th className="pb-3 font-medium">Nom</th>
                        <th className="pb-3 font-medium">Email</th>
                        <th className="pb-3 font-medium">Rôle</th>
                        <th className="pb-3 font-medium">Présences</th>
                        <th className="pb-3 font-medium">Récitations</th>
                        <th className="pb-3 font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {staff.map((s) => {
                        const isPrivileged =
                          s.role === "super_admin" || s.role === "admin";
                        const canAttendance =
                          isPrivileged || Boolean(s.permissions?.attendance);
                        const canRecitations =
                          isPrivileged || Boolean(s.permissions?.recitations);

                        return (
                          <tr
                            key={s.id}
                            className="border-b last:border-0 hover:bg-slate-50"
                          >
                            <td className="py-3 font-medium">{s.name || "—"}</td>
                            <td className="py-3 text-slate-600">
                              {s.email || "—"}
                            </td>
                            <td className="py-3">
                              <Select
                                value={s.role}
                                onValueChange={(v) =>
                                  updateRole(s.id, v as AppRole)
                                }
                              >
                                <SelectTrigger className="w-40">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="super_admin">
                                    Super admin
                                  </SelectItem>
                                  <SelectItem value="admin">
                                    Gestionnaire
                                  </SelectItem>
                                  <SelectItem value="user">Utilisateur</SelectItem>
                                </SelectContent>
                              </Select>
                            </td>
                            <td className="py-3">
                              <Switch
                                checked={canAttendance}
                                disabled={!isSuperAdmin || isPrivileged}
                                onCheckedChange={(checked) =>
                                  updatePermissions(s.id, {
                                    ...(s.permissions || {}),
                                    attendance: checked,
                                  })
                                }
                              />
                            </td>
                            <td className="py-3">
                              <Switch
                                checked={canRecitations}
                                disabled={!isSuperAdmin || isPrivileged}
                                onCheckedChange={(checked) =>
                                  updatePermissions(s.id, {
                                    ...(s.permissions || {}),
                                    recitations: checked,
                                  })
                                }
                              />
                            </td>
                            <td className="py-3">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-red-600 hover:text-red-700"
                                disabled={s.role === "super_admin"}
                                onClick={() => {
                                  if (
                                    confirm(
                                      `Retirer ${s.name || s.email} de l'équipe ?`
                                    )
                                  ) {
                                    removeStaff(s.id);
                                  }
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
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
        )
      ) : shareMode ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Settings className="h-16 w-16 mx-auto mb-4 text-orange-500" />
            <h3 className="text-xl font-semibold text-slate-900 mb-2">
              Accès restreint
            </h3>
            <p className="text-slate-600 mb-4">
              L'administration n'est pas disponible en mode partage.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Header avec stats */}
          <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            <Settings className="h-6 w-6 text-slate-700" />
            Administration - Gestion des Événements
          </CardTitle>
          <CardDescription>
            Vacances, séminaires, jours fériés et événements spéciaux
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-blue-50 p-4 rounded-lg border border-blue-100">
              <div className="flex items-center gap-2">
                <Umbrella className="h-4 w-4 text-blue-600" />
                <span className="text-sm font-medium text-blue-700">Vacances</span>
              </div>
              <p className="text-2xl font-bold text-blue-800 mt-2">
                {vacationCount}
              </p>
            </div>
            
            <div className="bg-purple-50 p-4 rounded-lg border border-purple-100">
              <div className="flex items-center gap-2">
                <School className="h-4 w-4 text-purple-600" />
                <span className="text-sm font-medium text-purple-700">Séminaires</span>
              </div>
              <p className="text-2xl font-bold text-purple-800 mt-2">
                {seminarCount}
              </p>
            </div>
            
            <div className="bg-green-50 p-4 rounded-lg border border-green-100">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-green-600" />
                <span className="text-sm font-medium text-green-700">Jours fériés</span>
              </div>
              <p className="text-2xl font-bold text-green-800 mt-2">
                {holidayCount}
              </p>
            </div>
            
            <div className="bg-amber-50 p-4 rounded-lg border border-amber-100">
              <div className="flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-amber-600" />
                <span className="text-sm font-medium text-amber-700">Sessions spéciales</span>
              </div>
              <p className="text-2xl font-bold text-amber-800 mt-2">
                {specialSessionCount}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Bouton d'ajout */}
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-semibold">Événements programmés</h3>
        <Button onClick={() => setShowForm(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Nouvel événement
        </Button>
      </div>

      {/* Formulaire */}
      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>
              {editingEvent ? 'Modifier événement' : 'Nouvel événement'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Titre *</Label>
                  <Input
                    value={formData.title}
                    onChange={(e) => setFormData({...formData, title: e.target.value})}
                    required
                    placeholder="Vacances d'hiver, Séminaire..."
                  />
                </div>
                
                <div className="space-y-2">
                  <Label>Type d'événement *</Label>
                  <Select
                    value={formData.event_type}
                    onValueChange={(value: EventType) => 
                      setFormData({...formData, event_type: value})
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Sélectionnez un type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="vacation">Vacances</SelectItem>
                      <SelectItem value="seminar">Séminaire</SelectItem>
                      <SelectItem value="holiday">Jour férié</SelectItem>
                      <SelectItem value="special_session">Session spéciale</SelectItem>
                      <SelectItem value="maintenance">Maintenance</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Date de début *</Label>
                  <Input
                    type="date"
                    value={formData.start_date}
                    onChange={(e) => setFormData({...formData, start_date: e.target.value})}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label>Date de fin *</Label>
                  <Input
                    type="date"
                    value={formData.end_date}
                    onChange={(e) => setFormData({...formData, end_date: e.target.value})}
                    required
                    min={formData.start_date}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Description (optionnel)</Label>
                <Textarea
                  value={formData.description}
                  onChange={(e) => setFormData({...formData, description: e.target.value})}
                  placeholder="Détails de l'événement..."
                  rows={3}
                />
              </div>

              <div className="space-y-2">
                <Label>Groupes concernés (laisser vide pour tous)</Label>
                <div className="flex flex-wrap gap-2">
                  {institutGroups.map((group) => (
    <Button
      key={group}
      type="button"
      size="sm"
      variant={formData.groups.includes(group) ? "default" : "outline"}
      onClick={() => {
        const newGroups = formData.groups.includes(group)
          ? formData.groups.filter(g => g !== group)
          : [...formData.groups, group];
        setFormData({...formData, groups: newGroups});
      }}
    >
      {group}
    </Button>
  ))}
</div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex items-center space-x-2">
                  <Switch
                    checked={formData.exclude_from_stats}
                    onCheckedChange={(checked) => 
                      setFormData({...formData, exclude_from_stats: checked})
                    }
                  />
                  <Label>Exclure des statistiques de présence</Label>
                </div>

                <div className="flex items-center space-x-2">
                  <Switch
                    checked={formData.requires_attendance}
                    onCheckedChange={(checked) => 
                      setFormData({...formData, requires_attendance: checked})
                    }
                  />
                  <Label>Nécessite prise de présence</Label>
                </div>
              </div>

              <div className="flex justify-end space-x-2 pt-4">
                <Button type="button" variant="outline" onClick={resetForm}>
                  Annuler
                </Button>
                <Button type="submit" disabled={loading}>
                  {editingEvent ? 'Mettre à jour' : 'Créer'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Liste des événements */}
      <Card>
        <CardContent className="p-6">
          {loading ? (
            <div className="text-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
              <p className="text-slate-600 mt-2">Chargement des événements...</p>
            </div>
          ) : events.length === 0 ? (
            <div className="text-center py-8 text-slate-500">
              <Calendar className="h-12 w-12 mx-auto mb-4 text-slate-300" />
              <p>Aucun événement programmé</p>
            </div>
          ) : (
            <div className="space-y-4">
              {[...events]
                .sort((a, b) =>
                  (b.start_date || "").localeCompare(a.start_date || "")
                )
                .map((event) => {
                const Icon = eventTypeIcons[event.event_type] || AlertTriangle;
                const today = new Date().toISOString().split('T')[0];
                const isActive = today >= event.start_date && today <= event.end_date;
                const isFuture = today < event.start_date;
                const isPast = today > event.end_date;

                return (
                  <div
                    key={event.id}
                    className={`p-4 border rounded-lg ${
                      eventTypeColors[event.event_type] || "bg-gray-100 text-gray-800 border-gray-200"
                    } ${isActive ? 'ring-2 ring-opacity-50 ring-current' : ''}`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-start gap-3">
                        <div className={`p-2 rounded-lg ${
                          eventTypeColors[event.event_type]?.split(' ')[0] || "bg-gray-100"
                        }`}>
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-semibold">{event.title}</h4>
                            <Badge variant="outline" className="text-xs">
                              {eventTypeLabels[event.event_type] || event.event_type}
                            </Badge>
                            <Badge variant="outline" className="text-xs">
                              Année {schoolYearLabel(event.start_date)}
                            </Badge>
                          </div>
                          
                          {event.description && (
                            <p className="text-sm text-slate-600 mt-1">{event.description}</p>
                          )}
                          
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 mt-2">
                            <div className="flex items-center gap-1">
                              <Calendar className="h-3 w-3 text-slate-500" />
                              <span className="text-sm">
                                {format(new Date(event.start_date), 'dd MMM yyyy', { locale: fr })} - 
                                {format(new Date(event.end_date), 'dd MMM yyyy', { locale: fr })}
                              </span>
                            </div>
                            
                            {event.groups && event.groups.length > 0 ? (
                              <div className="flex items-center gap-1">
                                <Users className="h-3 w-3 text-slate-500" />
                                <span className="text-sm">
                                  {event.groups.join(', ')}
                                </span>
                              </div>
                            ) : (
                              <Badge variant="outline" className="text-xs w-fit">
                                Tous les groupes
                              </Badge>
                            )}
                          </div>
                          
                          <div className="flex flex-wrap gap-2 mt-3">
                            <Badge variant={event.exclude_from_stats ? "secondary" : "outline"}>
                              {event.exclude_from_stats ? (
                                <XCircle className="h-3 w-3 mr-1" />
                              ) : (
                                <CheckCircle className="h-3 w-3 mr-1" />
                              )}
                              {event.exclude_from_stats ? 'Exclu des stats' : 'Inclu dans stats'}
                            </Badge>
                            
                            <Badge variant={event.requires_attendance ? "default" : "outline"}>
                              {event.requires_attendance ? 'Présence requise' : 'Pas de présence'}
                            </Badge>
                            
                            {isActive && (
                              <Badge className="bg-green-500">En cours</Badge>
                            )}
                            {isFuture && (
                              <Badge variant="outline" className="text-blue-600 border-blue-300">
                                À venir
                              </Badge>
                            )}
                            {isPast && (
                              <Badge variant="outline" className="text-gray-500 border-gray-300">
                                Terminé
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                      
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingEvent(event)}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-indigo-600 hover:text-indigo-700"
                          title="Dupliquer pour l'année suivante"
                          onClick={() => duplicateToNextYear(event)}
                        >
                          <Copy className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-red-600 hover:text-red-700"
                          onClick={() => handleDelete(event.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Membres archivés */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Archive className="h-5 w-5 text-slate-500" />
            Membres archivés
          </CardTitle>
          <CardDescription>
            Élèves désactivés mais dont les données de présence sont conservées
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loadingArchived ? (
            <div className="text-center py-4 text-slate-500">Chargement...</div>
          ) : (archivedMembers ?? []).length === 0 ? (
            <div className="text-center py-4 text-slate-400">
              Aucun membre archivé
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-slate-500">
                    <th className="pb-3 font-medium">Nom</th>
                    <th className="pb-3 font-medium">Prénom</th>
                    <th className="pb-3 font-medium">Groupe</th>
                    <th className="pb-3 font-medium">Archivé le</th>
                    <th className="pb-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(archivedMembers ?? []).map((m) => (
                    <tr key={m.id} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="py-3 font-medium uppercase">{m.lastName}</td>
                      <td className="py-3">{m.firstName}</td>
                      <td className="py-3">
                        <Badge variant="outline">{m.group}</Badge>
                      </td>
                      <td className="py-3 text-slate-500">
                        {m.deleted_at ? new Date(m.deleted_at).toLocaleDateString("fr-FR") : "—"}
                      </td>
                      <td className="py-3">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-emerald-600 hover:text-emerald-700"
                          onClick={() => onRestoreMember?.(m.id)}
                        >
                          <RotateCcw className="h-4 w-4 mr-1" />
                          Restaurer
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
        </>
      )}
    </div>
  );
};