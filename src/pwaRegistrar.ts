/**
 * Mise à jour PWA, en particulier pour les applications installées sur iPhone.
 * Le service worker est enregistré manuellement afin de déclencher une recherche
 * de nouvelle version au retour dans l'application, puis recharger la page quand
 * un nouveau contrôleur prend la main.
 */
export const enregistrerServiceWorker = (): void => {
  if (!import.meta.env.PROD || typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;

  const base = import.meta.env.BASE_URL || "/";
  const dejaControle = Boolean(navigator.serviceWorker.controller);
  let rechargementEnCours = false;

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!dejaControle || rechargementEnCours) return;
    rechargementEnCours = true;
    window.location.reload();
  });

  const verifierMiseAJour = async (): Promise<void> => {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    } catch {
      // Hors ligne ou navigateur sans mise à jour disponible.
    }
  };

  window.addEventListener("load", () => {
    void navigator.serviceWorker
      .register(`${base}sw.js`, {
        scope: base,
        updateViaCache: "none",
      })
      .then((registration) => registration.update())
      .catch(() => {
        // Le service worker est optionnel : l'application reste utilisable.
      });

    window.setInterval(verifierMiseAJour, 30 * 60 * 1000);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void verifierMiseAJour();
  });
  window.addEventListener("focus", () => void verifierMiseAJour());
};
