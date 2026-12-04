// Câblage réel de données.ts (Neon + institut courant + toast).
// Les tests importent donnees.ts et injectent leur propre client.

import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { getCurrentInstitutId } from "@/lib/institutes";
import { formatDateForInput } from "@/utils/dateUtils";
import { configurerDonnees, type ClientDonnees } from "./donnees";

configurerDonnees({
  client: supabase as unknown as ClientDonnees,
  estAttanzil: () => getCurrentInstitutId() === "attanzil",
  aujourdhui: () => formatDateForInput(new Date()),
  notifier: (message) => toast.error(message),
});

export * from "./donnees";
