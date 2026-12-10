# Consignes pour les agents — brume-api

Ce fichier regroupe les règles transverses à respecter à chaque nouvelle fonctionnalité ou correction dans `brume_back`.

## 1. Journalisation structurée obligatoire (T-019)

Toute nouvelle fonctionnalité doit utiliser le système de logs structurés déjà en place (`src/common/logging/`, détaillé dans `docs/LOGGING.md`).

- **Logger unique** : utiliser exclusivement `private readonly logger = new Logger(MaClasse.name);` depuis `@nestjs/common`. Ne jamais utiliser `console.log`, `console.warn` ou `console.error` dans `src/`.
- **Sorties et corrélation automatiques** : le `StructuredLogger` global formate chaque log en JSON, injecte automatiquement `timestamp`, `level`, `context` et `requestId` (corrélé avec `X-Request-ID` via `AsyncLocalStorage`), filtre les données sensibles, applique `LOG_LEVEL`, et écrit à la fois en console (`stdout`/`stderr`) et dans `storage/logs/DD-MM-YYYY.log` (compression `.gz` à 3 jours, suppression à 15 jours).
- **Événements métier obligatoires** : sur chaque parcours métier significatif (authentification, panier, checkout, commande, paiement, webhook, stock, back-office, emails), émettre des événements structurés au format JSON avec un code `event` stable en `SCREAMING_SNAKE_CASE` et un `message` explicite :
  ```ts
  this.logger.warn(
    JSON.stringify({
      event: 'CART_ITEM_ADD_REJECTED',
      reason: 'OUT_OF_STOCK',
      targetId: format.id,
      requestedQuantity: targetQty,
      availableStock: format.stock,
      message: 'Refus d ajout au panier : stock insuffisant',
    }),
  );
  ```
- **Choix des niveaux** :
  - `debug` : détails techniques, entrées de contrôleur ou lectures simples (masqués quand `LOG_LEVEL=info`).
  - `log` (`info`) : événements métier réussis importants (`AUTH_LOGIN_SUCCEEDED`, `CART_ITEM_ADDED`, `ORDER_CREATED`, etc.).
  - `warn` : refus métier ou de sécurité attendus (`AUTH_LOGIN_REJECTED`, `CART_ITEM_ADD_REJECTED`, refus de concurrence, stock insuffisant).
  - `error` : erreurs techniques serveur, défaillances BDD ou prestataires externes.
- **Confidentialité stricte** : ne jamais inclure dans un log de mot de passe, jeton (`Bearer`, OAuth, reset, confirmation), cookie, clé secrète, adresse e-mail, nom/prénom, téléphone, adresse postale, message libre utilisateur ou URL brute avec query string (utiliser les modèles de routes et des identifiants UUID anonymes).
- **Pas d'emojis** dans le code ni dans les logs.
- **Erreurs HTTP** : laisser `ApiExceptionFilter` journaliser `HTTP_ERROR` (avec `validationFields` sur les `400` et la `trace` côté serveur uniquement sur les erreurs inattendues `5xx`) sans jamais exposer de trace technique au client.

## 2. Règles d'architecture clés

- Suivre l'architecture modulaire décrite dans `docs/ARCHITECTURE.md` (contrôleurs fins, logique métier dans les services).
- Accéder aux variables d'environnement uniquement via `src/config/config.ts` ou `ConfigService` (règle ESLint `no-process-env`).
- Calculer tous les prix et totaux en centimes entiers côté serveur uniquement.
- Gérer tout changement de schéma par migration TypeORM versionnée (jamais `synchronize: true`).
- Vérifier `npm run lint`, `npm test` et `npm run build` avant toute proposition de commit ou de Pull Request.
