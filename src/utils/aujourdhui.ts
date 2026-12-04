import { formatDateForInput } from "./dateUtils.ts";

const CLE_E2E = "e2e_aujourdhui";
const FORMAT_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Date "aujourd'hui" de l'application, au format YYYY-MM-DD.
 *
 * La surcharge localStorage n'est lue qu'en mode Vite e2e : elle ne peut
 * jamais s'activer dans une build de production ou en développement normal.
 */
export const aujourdhui = (): string => {
  const env = (
    import.meta as ImportMeta & { readonly env?: { readonly MODE?: string } }
  ).env;

  if (env?.MODE === "e2e") {
    try {
      const valeur = globalThis.localStorage?.getItem(CLE_E2E);
      if (valeur && FORMAT_DATE.test(valeur)) return valeur;
    } catch {
      // localStorage indisponible : date réelle.
    }
  }

  return formatDateForInput(new Date());
};
