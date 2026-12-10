# Logs structurés et traçabilité — brume-api (T-019)

L'API produit des logs structurés au format **JSON une ligne par événement** (NDJSON) sur deux sorties simultanées :

1. **Console du serveur** (`stdout` pour `info`, `debug`, `verbose` ; `stderr` pour `warn`, `error`, `fatal`), exploitable directement en terminal ou via `docker compose logs api`.
2. **Fichiers quotidiens dans `storage/logs/`** au format `DD-MM-YYYY.log` (ex. `storage/logs/10-12-2026.log`), avec rotation automatique :
   - **À partir de 3 jours** : compression automatique au format gzip (`07-12-2026.log.gz`) et suppression du `.log` brut.
   - **À partir de 15 jours** : suppression définitive des anciens fichiers `.log` et `.log.gz`.

Les fichiers générés dans `storage/logs/` sont ignorés par Git (`storage/logs/.gitignore`).

Ce socle constitue la journalisation technique et métier commune de l'API (tâche **T-019 / SCRUM-364**). Les évolutions ultérieures de supervision ou d'alerting (notamment **T-014 — Surveiller les ventes et préparer le traitement des incidents**) s'appuient directement sur ce format sans dupliquer le mécanisme de journalisation.

---

## Format d'un log

Chaque ligne JSON contient systématiquement :

| Champ | Description |
|---|---|
| `timestamp` | Date et heure UTC au format ISO-8601 (`2026-12-10T09:45:12.345Z`). |
| `level` | Niveau du log : `fatal`, `error`, `warn`, `info`, `debug`, `verbose`. |
| `context` | Module ou composant émetteur (`HttpRequest`, `ApiExceptionFilter`, `PasswordAuthService`, `CartService`, etc.). |
| `requestId` | Identifiant UUID unique de la requête HTTP (propagé automatiquement via `AsyncLocalStorage` dans tous les logs d'une même requête, absent pour les tâches de fond). |
| `message` | Message exploitable décrivant l'événement. |
| `event` | Code stable d'événement technique ou métier lorsqu'applicable (`HTTP_REQUEST`, `HTTP_ERROR`, `AUTH_LOGIN_REJECTED`, `CART_ITEM_ADD_REJECTED`, etc.). |

Champs additionnels selon l'événement :
- **Requête HTTP (`HTTP_REQUEST`)** : `method`, `route` (modèle de route Express, ex. `/api/products/:id`), `status`, `durationMs`.
- **Erreur HTTP (`HTTP_ERROR`)** : `method`, `route`, `status`, `code`, `validationFields` (champs et contraintes en erreur sur `400 VALIDATION_ERROR`, sans jamais journaliser les valeurs), `errorName` (erreurs inattendues), `databaseCode` (code SQLSTATE 5 caractères si erreur PostgreSQL), `trace` (pile technique côté serveur uniquement pour les erreurs inattendues).

---

## Configuration des niveaux et fichiers (`LOG_*`)

| Variable | Valeur par défaut | Description |
|---|---|---|
| `LOG_LEVEL` | `debug` (dev), `info` (prod/test) | Niveau minimal émis : `fatal`, `error`, `warn`, `info` (alias `log`), `debug`, `verbose`. |
| `LOG_TO_FILE` | `true` (`false` en `NODE_ENV=test`) | Active ou désactive l'écriture dans les fichiers quotidiens. |
| `LOG_DIR` | `storage/logs` | Répertoire cible des fichiers quotidiens `DD-MM-YYYY.log`. |
| `LOG_COMPRESS_AFTER_DAYS` | `3` | Nombre de jours avant compression automatique en `.log.gz`. |
| `LOG_RETENTION_DAYS` | `15` | Nombre de jours avant suppression définitive des fichiers `.log` et `.log.gz`. |

Exemple pour masquer les messages de debug localement :

```bash
LOG_LEVEL=info npm run start:dev
```

---

## Confidentialité et filtrage

- **Modèles de routes uniquement** : les logs HTTP utilisent les modèles Express (`/api/products/:id`, `/api/cart/items/:itemId`, ou `unmatched`), jamais les URLs brutes ni les paramètres de requête (`?token=...`).
- **Filtrage automatique** : le logger (`src/common/logging/log-sanitizer.ts`) remplace automatiquement par `[REDACTED]` les clés et motifs sensibles (mots de passe, jetons `Bearer`/`Basic`, cookies `brume_session`/`brume_oauth`/`brume_cart`, clés secrètes, adresses e-mail et données personnelles).
- **Erreurs côté client** : aucune trace technique (`trace`, `stack`, détail SQL) n'est jamais renvoyée dans les réponses HTTP.

---

## Principaux événements métier et techniques

| Événement | Niveau | Contexte | Signification |
|---|---|---|---|
| `SERVER_STARTED` | `info` | `Bootstrap` | Démarrage du serveur HTTP (`port`, `logLevel`). |
| `HTTP_REQUEST` | `info` | `HttpRequest` | Fin d'une requête HTTP (`method`, `route`, `status`, `durationMs`). |
| `HTTP_ERROR` | `warn` / `error` | `ApiExceptionFilter` | Exception interceptée (4xx en `warn`, 5xx/inattendue en `error` avec `trace`). |
| `AUTH_LOGIN_SUCCEEDED` | `info` | `PasswordAuthService` | Connexion réussie. |
| `AUTH_LOGIN_REJECTED` | `warn` | `PasswordAuthService` | Refus de connexion (`INVALID_CREDENTIALS`, `ACCOUNT_BLOCKED`, `EMAIL_NOT_CONFIRMED`). |
| `AUTH_OAUTH_REJECTED` | `warn` | `AuthService` | Refus lors du callback OAuth Google. |
| `AUTH_LOGOUT_SUCCEEDED` | `info` | `SessionsService` | Révocation de session lors de la déconnexion. |
| `CART_ITEM_ADDED` | `info` | `CartService` | Article ajouté au panier (`format`, `box`, `gift_card`). |
| `CART_ITEM_ADD_REJECTED` | `warn` | `CartService` | Refus d'ajout au panier (`OUT_OF_STOCK`, `INVALID_PRICE`, `PRODUCT_FORMAT_NOT_FOUND`, `BOX_NOT_FOUND`, `VALIDATION_ERROR`). |

---

## Exemple 1 : Retrouver tous les logs d'une requête

1. Dans le navigateur (onglet **Réseau** des DevTools) ou dans la réponse JSON d'une erreur, relever l'en-tête de réponse **`X-Request-ID`**, par exemple :

   ```text
   X-Request-ID: 8c6f7e2a-4c32-4c9a-9f1b-2b7a0e1d4c55
   ```

2. Filtrer les logs du serveur avec `grep` (dans le fichier quotidien, dans une archive `.gz` avec `zgrep`, ou dans la sortie Docker) et éventuellement `jq` pour une lecture formatée :

   ```bash
   # Dans le fichier quotidien local :
   grep "8c6f7e2a-4c32-4c9a-9f1b-2b7a0e1d4c55" storage/logs/10-12-2026.log | jq .

   # Dans une archive compressée (entre 3 et 15 jours) :
   zgrep "8c6f7e2a-4c32-4c9a-9f1b-2b7a0e1d4c55" storage/logs/06-12-2026.log.gz | jq .

   # Via Docker :
   docker compose logs api | grep "8c6f7e2a-4c32-4c9a-9f1b-2b7a0e1d4c55" | jq .
   ```

3. Exemple de trace corrélée pour un refus d'ajout au panier (stock insuffisant) :

   ```json
   {"timestamp":"2026-12-10T09:42:10.112Z","level":"warn","context":"CartService","requestId":"8c6f7e2a-4c32-4c9a-9f1b-2b7a0e1d4c55","event":"CART_ITEM_ADD_REJECTED","reason":"OUT_OF_STOCK","itemType":"format","targetId":"0519ba12-bdf4-4bee-91c7-900c82916d59","requestedQuantity":50,"availableStock":34,"message":"Refus d ajout au panier : stock insuffisant"}
   {"timestamp":"2026-12-10T09:42:10.114Z","level":"warn","context":"ApiExceptionFilter","requestId":"8c6f7e2a-4c32-4c9a-9f1b-2b7a0e1d4c55","event":"HTTP_ERROR","method":"POST","route":"/api/cart/items","status":409,"code":"OUT_OF_STOCK","message":"POST /api/cart/items refuse (OUT_OF_STOCK)"}
   {"timestamp":"2026-12-10T09:42:10.115Z","level":"info","context":"HttpRequest","requestId":"8c6f7e2a-4c32-4c9a-9f1b-2b7a0e1d4c55","event":"HTTP_REQUEST","method":"POST","route":"/api/cart/items","status":409,"durationMs":9,"message":"POST /api/cart/items 409 (9ms)"}
   ```

---

## Exemple 2 : Analyser une erreur inattendue (5xx)

Lorsqu'une erreur technique inattendue survient, le client reçoit une réponse générique sans aucune trace technique, mais accompagnée du `requestId` :

```json
{
  "statusCode": 503,
  "code": "SERVICE_UNAVAILABLE",
  "message": "Service indisponible. Réessayez.",
  "path": "/api/products/8ac06346-f11b-4118-afa9-0a494c17dfdd",
  "requestId": "4f2a1d90-18e3-44b2-a13c-9c7b34e2a109",
  "timestamp": "2026-12-10T09:45:02.401Z"
}
```

Côté serveur, la recherche sur cet identifiant permet d'isoler immédiatement l'erreur, son code SQL éventuel et sa pile technique :

```bash
docker compose logs api | grep "4f2a1d90-18e3-44b2-a13c-9c7b34e2a109" | jq 'select(.level == "error")'
```

Résultat côté serveur :

```json
{
  "timestamp": "2026-12-10T09:45:02.400Z",
  "level": "error",
  "context": "ApiExceptionFilter",
  "requestId": "4f2a1d90-18e3-44b2-a13c-9c7b34e2a109",
  "event": "HTTP_ERROR",
  "message": "Erreur inattendue lors du traitement de la requete",
  "method": "GET",
  "route": "/api/products/:id",
  "status": 503,
  "code": "SERVICE_UNAVAILABLE",
  "errorName": "QueryFailedError",
  "databaseCode": "42P01",
  "trace": "QueryFailedError\n    at PostgresQueryRunner.query (...)"
}
```

On identifie ainsi immédiatement la route touchée (`/api/products/:id`), le type d'exception (`QueryFailedError`), le code PostgreSQL (`42P01`) et le point exact dans la pile d'appels (`trace`), sans exposition de données sensibles ni de stack côté client.
