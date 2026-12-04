// Câblage réel de données.ts (Neon + institut courant + toast).
// Les tests importent donnees.ts et injectent leur propre client.

import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { getCurrentInstitutId } from "@/lib/institutes";
import { aujourdhui } from "@/utils/aujourdhui";
import { configurerDonnees, type ClientDonnees } from "./donnees";

configurerDonnees({
  client: supabase as unknown as ClientDonnees,
  estAttanzil: () => getCurrentInstitutId() === "attanzil",
  aujourdhui,
  notifier: (message) => toast.error(message),
});

export * from "./donnees";
