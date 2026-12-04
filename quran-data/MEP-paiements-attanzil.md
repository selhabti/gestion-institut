# MEP — Paiements V2 Attanzil

> Périmètre : **Attanzil uniquement**. Zayed n'est ni migré ni redéployé.
> État au 2026-12-04 : code et recette terminés sur les copies ; **la production n'est pas migrée**.
> Ne pas exécuter le SQL de production avant que le nouveau code soit prêt à être déployé dans le même créneau.

## 0. Preuves de recette

### Copies Attanzil

| Copie | État du schéma | Écran obtenu | Issa, Fatoumata, Mohammed |
|---|---|---|---|
| `br-blue-rain-zareg8p9` | non migré | ancien écran + bandeau migration | `150 € / 150 €`, statut legacy « Payé » |
| `br-tiny-sun-zafb7ycc` | migré | nouvel écran | `Soldé`, reste `0,00 €` |

Contrôles complémentaires :

- aucune écriture Data API sur la copie non migrée (`writes: []`) ;
- aucune écriture Data API sur la copie migrée ;
- captures : `captures/paiements-copie-non-migree.png` et `captures/paiements-copie-migree.png` ;
- tests unitaires : `npm test` → **72/72** ;
- e2e : `npx playwright test` → **16/16** ;
- spec e2e inchangé : `f1a4d8729218c5c363350f43b382c949033df3fd68e4775302987578bc71f81b` ;
- type-check : OK ;
- build production : OK.

### Non-régression Zayed

Branche copie : `br-restless-sea-zaxbkcsn` (`zayed-copy-paiements-20261204`), endpoint `ep-dawn-recipe-zavswt65`.
La production Zayed (`ep-raspy-meadow-za2q1s4p`) n'a pas été utilisée.

| Indicateur | Branche Paiements | Master | Identique |
|---|---:|---:|---|
| Élèves à jour / payés | `0/29` | `0/29` | oui |
| Retardataires | `29` | `29` | oui |
| Encaissé du mois courant | `0 €` | `0 €` | oui |
| Erreurs console | `0` | `0` | oui |

Captures : `captures/zayed-cotisations-branch.png` et `captures/zayed-cotisations-master.png`.

### Garde-fou de schéma

- base **non migrée** : `detecterSchemaPaiements()` renvoie `ancien`, l'ancien écran est rendu ;
  les opérations d'écriture sont refusées avant appel (`encaisser`, `annuler`, `enregistrerPlan`) ;
- base **migrée** : `detecterSchemaPaiements()` renvoie `nouveau`, le nouvel écran est rendu ;
- la détection ne fait qu'une lecture de contrôle (`payments` avec `echeance_id`) et utilise
  le cache mémoire ; elle ne modifie aucune donnée.

## a. Avant la MEP

1. Vérifier qu'aucun encaissement n'est en cours de saisie et prévenir les utilisateurs.
2. Créer une branche Neon de sauvegarde de la production, nommée par exemple
   `sauvegarde-paiements-20261204-2000`, à partir de la branche de production
   `br-dark-flower-zaj619us`.
3. Relever et consigner les compteurs de référence de la production :
   - nombre de paiements : **11** ;
   - total des paiements : **890,00 €** ;
   - nombre d'échéances : **28** ;
   - nombre d'exclusions : **0**.
4. Conserver la branche de sauvegarde jusqu'à validation complète.

## b. Migration base de production

Exécuter `quran-data/neon-paiements-v2-attanzil.sql` **sur la branche de production**.
Le script est transactionnel et crée ses propres sauvegardes internes :
`payment_plan_sauvegarde_20261204` et `payments_sauvegarde_20261204`.

Contrôles immédiats : le script doit se terminer sans erreur ; les compteurs internes
doivent être identiques à ceux du point a.

## c. Déploiement du nouveau code

Déployer **immédiatement** la version contenant la Phase 3 (écran Paiements Attanzil),
sans laisser la production avec l'ancien code face au nouveau schéma.

## d. Contrôles après déploiement

1. Mêmes nombres et même total qu'au point a : **11 paiements / 890,00 € / 28 échéances / 0 exclusion**.
2. Vérifier que le tableau des élèves est identique au tableau **Option B prod** validé en Phase 1b.
3. Faire un encaissement de test sur un élève de test, puis l'annuler avec un motif.
   - le paiement doit rester visible dans l'historique, barré et marqué annulé ;
   - le reste dû doit redevenir identique avant/après l'annulation.
4. Tester l'export CSV et l'ouverture dans Excel/LibreOffice.
5. Vérifier les captures de non-régression Zayed ; ne jamais utiliser la production Zayed comme base de test.

## e. Retour arrière

### Code

Redéployer le commit de production précédent (avant la Phase 3), via le workflow
GitHub Pages / `deploy.yml`, puis vérifier que la page et l'API répondent.

### Base

La migration est non destructive et conserve les sauvegardes internes, mais la
procédure recommandée est la branche de sauvegarde créée au point a :

1. Suspendre les écritures applicatives (ou couper le trafic).
2. Dans Neon Console → Branches, sélectionner la branche de sauvegarde
   `sauvegarde-paiements-...`.
3. Créer une branche de restauration depuis cette sauvegarde, ou utiliser
   « Restore / Reset from parent » selon l'interface Neon disponible.
4. Faire pointer les URLs Attanzil (`VITE_INSTITUT_ATTANZIL_AUTH_URL` et
   `VITE_INSTITUT_ATTANZIL_DATA_API_URL`) vers la branche restaurée si son endpoint diffère.
5. Redéployer l'ancien code avec ces URLs, puis vérifier :
   - 11 paiements / 890,00 € / 28 échéances ;
   - étudiants et paiements inchangés ;
   - aucune écriture de test restante.
6. Ne supprimer la branche de sauvegarde qu'après validation écrite du retour arrière.

Les tables `payment_plan_sauvegarde_20261204` et `payments_sauvegarde_20261204`
restent disponibles comme filet de sécurité SQL complémentaire.
