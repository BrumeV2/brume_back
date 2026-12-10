# Contrat d'API — MVP (T-003)

> **Source de vérité** : [`contract/openapi.yaml`](contract/openapi.yaml) (D-018). Ce document en explique les règles.
> Modèle de données : [`DATA-MODEL.md`](DATA-MODEL.md). Décisions : [`DECISIONS.md`](DECISIONS.md).

## Utiliser le contrat côté front (développement en parallèle)

```bash
# Mock de l'API à partir du contrat (réponses = exemples du contrat)
# ⚠️ URL de base du mock : http://localhost:4010 (SANS /api) — vs http://localhost:3000/api pour la vraie API
npx @stoplight/prism-cli@5 mock docs/contract/openapi.yaml

# Forcer une réponse d'erreur précise depuis le front (header Prefer) :
#   Prefer: code=409, example=priceChanged

# Prévisualiser la doc
npx @redocly/cli@1 preview-docs docs/contract/openapi.yaml

# Générer les types TypeScript du front à partir du contrat
npx openapi-typescript@7 docs/contract/openapi.yaml -o src/api/schema.d.ts
```

- [`contract/seed.json`](contract/seed.json) est le **jeu de données de référence** (catégories, produits, variantes, livraison, comptes de test, une commande payée). Le front s'en sert pour ses fixtures. Les comptes de ce fichier sont uniquement des profils fictifs pour le mock, sans identifiants Google utilisables. Ils ne provisionnent pas de comptes réels ni de compte administrateur. Le chargement des autres fixtures fera l'objet d'une migration de seed distincte.
- Pour le back, `GET /api/docs-json` (Swagger généré) doit rester **conforme** à `openapi.yaml`. Un test de conformité sera ajouté en CI.

## Conventions

| Sujet | Règle |
|---|---|
| URL de base | `/api` ; routes back-office sous `/api/admin/…` |
| Format | JSON, `camelCase` |
| Identifiants | UUID v4 |
| Dates | ISO 8601 en UTC (`2026-10-09T14:30:00.000Z`) |
| Montants | **entiers en centimes**, suffixe `Cents`, toujours en EUR. Le front ne recalcule jamais un total |
| Taux | entiers en points de base, suffixe `Bps` |
| Pagination | `?page=1&limit=20` (`limit` ≤ 100) → `{ "data": [...], "meta": { "page", "limit", "total", "totalPages" } }` |
| Tri | `?sort=price_asc` (valeurs listées par route) |
| Création | `201` + ressource créée ; suppression `204` sans corps |
| Idempotence | `POST /orders` accepte un header `Idempotency-Key` (UUID) : renvoyer la même clé renvoie la même commande, sans doublon |

## Authentification et contrôle d'accès

- Connexion et inscription Google uniquement via `GET /auth/google` puis `GET /auth/google/callback`.
- Le callback pose un cookie opaque `brume_session` HttpOnly, Secure hors localhost, SameSite=Lax. Aucun jeton applicatif n'est restitué dans le JSON.
- Le front envoie `credentials: 'include'`. Les mutations exigent une `Origin` autorisée et `X-CSRF-Protection: 1`.
- Chaque requête privée vérifie la session en base, son expiration, sa révocation et l'état du compte. Une 401 impose une nouvelle connexion ; il n'y a pas de route refresh.
- `POST /auth/logout` révoque uniquement la session courante et retourne 204 après persistance réussie.
- Configuration, intégration front et validation : [`AUTH.md`](AUTH.md).

| Rôle | Accès |
|---|---|
| **Public** (sans jeton) | catalogue, catégories, modes de livraison, inscription/connexion, webhook Stripe (signature vérifiée) |
| **CUSTOMER** | son profil, son panier, ses commandes et ses paiements, uniquement **ses propres** ressources |
| **ADMIN** | tout ce que fait CUSTOMER + toutes les routes `/admin/**` |

- Une ressource qui appartient à un autre client renvoie **`404`** et pas `403`, pour ne pas révéler qu'elle existe.
- Une route `/admin/**` appelée sans le rôle ADMIN renvoie `403 FORBIDDEN`.
- Côté code : `SessionGuard` global avec `@Public()` pour les exceptions ; une autorisation de rôle devra être ajoutée aux futures routes admin.

Les routes de carnet d’adresses US-048 sont implémentées. Exemple de requête, validation, défaut et contrôle du propriétaire : [ADDRESSES.md](ADDRESSES.md).

## Format d'erreur

Toutes les erreurs ont la même forme. Le filtre global `ApiExceptionFilter` convertit aussi les erreurs du `ValidationPipe` dans ce format :

```json
{
  "statusCode": 409,
  "code": "OUT_OF_STOCK",
  "message": "Stock insuffisant pour 1 article.",
  "details": [{ "variantId": "…", "sku": "EG-100G", "requested": 3, "available": 1 }],
  "path": "/api/orders",
  "timestamp": "2026-10-09T14:30:00.000Z"
}
```

Le front se base sur `code`, qui est stable. `message` est un texte en français, lisible mais susceptible de changer.

### Catalogue des codes d'erreur

| HTTP | `code` | Quand | `details` |
|---|---|---|---|
| 400 | `VALIDATION_ERROR` | DTO invalide | `[{ field, constraints[] }]` |
| 400 | `WEBHOOK_SIGNATURE_INVALID` | signature Stripe incorrecte | — |
| 401 | `UNAUTHENTICATED` | identité Google refusée, compte non autorisé ou session absente, expirée ou révoquée | — |
| 503 | `AUTH_UNAVAILABLE` | fournisseur ou stockage indisponible | — |
| 403 | `FORBIDDEN` | rôle insuffisant | — |
| 404 | `NOT_FOUND` | ressource inexistante, archivée côté public, ou appartenant à un autre client | — |
| 409 | `OUT_OF_STOCK` | ajout au panier, modification ou création de commande au-delà du stock | `[{ variantId, sku, requested, available }]` |
| 409 | `PRODUCT_UNAVAILABLE` | variante ou produit archivé | `[{ variantId, sku }]` |
| 409 | `PRICE_CHANGED` | `expectedTotalCents` différent du total recalculé | `{ expectedTotalCents, actualTotalCents }` |
| 409 | `INVALID_ORDER_TRANSITION` | changement de statut non autorisé | `{ from, to, allowed[] }` |
| 409 | `ORDER_NOT_PAYABLE` | paiement d'une commande qui n'est pas `PENDING_PAYMENT` | `{ status }` |
| 409 | `IDEMPOTENCY_KEY_REUSED` | même `Idempotency-Key` avec un corps de requête différent | — |
| 410 | `RESERVATION_EXPIRED` | paiement tenté après expiration de la réservation (D-011) | — |
| 422 | `CART_EMPTY` | création de commande avec un panier vide | — |
| 422 | `SHIPPING_ZONE_NOT_SERVED` | adresse hors France métropolitaine continentale (D-003) | `{ postalCode, country }` |
| 422 | `SHIPPING_METHOD_UNAVAILABLE` | mode de livraison inconnu ou inactif | — |
| 422 | `AGE_DECLARATION_REQUIRED` | panier avec du CBD sans `ageDeclaration: true` (D-002) | `[{ sku }]` |
| 429 | `RATE_LIMITED` | trop de tentatives (login, inscription) | — |
| 502 | `PAYMENT_PROVIDER_ERROR` | Stripe indisponible ou en erreur | — |

## Routes du MVP

| Méthode | Route | Accès | US |
|---|---|---|---|
| GET | `/health` | public | — |
| **Auth** | | | |
| GET | `/auth/google` | public | 045, 046 |
| GET | `/auth/google/callback` | transaction navigateur | 045, 046 |
| POST | `/auth/logout` | cookie + CSRF | ADD-087 |
| **Compte** | | | |
| GET / PATCH | `/users/me` | CUSTOMER | 047 |
| GET / POST | `/users/me/addresses` | CUSTOMER | 048 (P1) |
| PATCH / DELETE | `/users/me/addresses/{id}` | CUSTOMER | 048 (P1) |
| **Catalogue** | | | |
| GET | `/categories` | public | 003 |
| GET | `/products` (`q`, `ingredients`, `ingredientsMatch`, `origin`, `typeTea`, `howMuchCaffeine`, `moment`, `minPrice`, `maxPrice`, `sort`, `page`, `limit`) | public | 001, 014, 015, 016, 017 |
| GET | `/products/{id}` (UUID) | public | 002, 004 |
| GET | `/ingredients` (`q`) | public | 015 |
| **Panier** | | | |
| GET / DELETE | `/cart` | CUSTOMER | 024 |
| POST | `/cart/items` | CUSTOMER | 021 |
| PATCH / DELETE | `/cart/items/{itemId}` | CUSTOMER | 022, 023 |
| POST | `/cart/merge` | CUSTOMER | 021 (D-017) |
| **Checkout et commandes** | | | |
| GET | `/shipping-methods` | public | 027, 052 |
| POST | `/checkout/quote` | CUSTOMER | 025, 026, 027, 028 |
| POST | `/orders` | CUSTOMER | 029, 033 |
| GET | `/orders` | CUSTOMER | 050 |
| GET | `/orders/{id}` | CUSTOMER | 030, 031, 035 |
| POST | `/orders/{id}/payment-session` | CUSTOMER | 034 (réessayer) |
| POST | `/orders/{id}/cancel` | CUSTOMER | — |
| **Paiement** | | | |
| POST | `/payments/stripe/webhook` | public + signature | 033, 034, 035 |
| **Back-office** | | | |
| GET / POST | `/admin/categories` | ADMIN | — |
| PATCH | `/admin/categories/{id}` | ADMIN | — |
| GET / POST | `/admin/products` | ADMIN | 080 — POST livré, voir [`PRODUCT-CREATION.md`](PRODUCT-CREATION.md) |
| GET / PATCH | `/admin/products/{id}` | ADMIN | 081 — livré, voir [`PRODUCT-UPDATE.md`](PRODUCT-UPDATE.md) |
| GET | `/admin/products/{id}/changes` | ADMIN | 081 — journal des modifications |
| POST | `/admin/products/{id}/archive` | ADMIN | 082 |
| POST | `/admin/products/{id}/variants` | ADMIN | 080 |
| PATCH | `/admin/variants/{id}` | ADMIN | 081 |
| POST | `/admin/variants/{id}/stock-adjustments` | ADMIN | 005 |
| GET | `/admin/orders` (`status`, `q`, `page`) | ADMIN | 083 |
| GET | `/admin/orders/{id}` | ADMIN | 083 |
| POST | `/admin/orders/{id}/transitions` | ADMIN | 083 |

### Le parcours d'achat, pas à pas

```
Front                                   API                                  Stripe
  │ POST /checkout/quote ───────────────▶│ recalcule tout, aucun effet de bord
  │◀──────────── récapitulatif (US-028) ─│
  │ POST /orders  (Idempotency-Key,      │
  │   expectedTotalCents = total affiché)│
  │                                      │─ transaction : vérifie stock, gèle les prix,
  │                                      │  réserve le stock, crée Order PENDING_PAYMENT
  │                                      │─ crée Checkout Session ──────────────▶│
  │◀──── 201 { order, checkoutUrl } ─────│
  │ redirection vers checkoutUrl ──────────────────────────────────────────────▶│
  │                                      │◀──── webhook checkout.session.completed
  │                                      │─ Payment SUCCEEDED, Order PAID, panier vidé, email
  │◀──────────── retour sur /commande/{id}?session_id=… ─────────────────────────│
  │ GET /orders/{id} (polling court       │
  │   tant que PENDING_PAYMENT)           │
```

- `expectedTotalCents` **ne fixe pas** le prix : l'API recalcule tout et, si le résultat est différent, renvoie `409 PRICE_CHANGED`. Le front affiche alors le nouveau récapitulatif.
- La page de retour ne déclenche aucune action. Elle relit la commande, dont le statut ne change que par webhook.

## États commande et paiement

### Commande (`OrderStatus`) : voir D-012

| De ↓ / Vers → | PENDING_PAYMENT | PAID | PREPARING | SHIPPED | DELIVERED | CANCELLED |
|---|---|---|---|---|---|---|
| *(création)* | ✅ client | | | | | |
| PENDING_PAYMENT | | ✅ webhook | | | | ✅ expiration · client · admin |
| PAID | | | ✅ admin | | | ✅ admin (+ remboursement total) |
| PREPARING | | | | ✅ admin | | ✅ admin (+ remboursement total) |
| SHIPPED | | | | | ✅ admin | |
| DELIVERED | | | | | | |
| CANCELLED | | | | | | |

`DELIVERED` et `CANCELLED` sont **terminaux**. Toute autre transition renvoie `409 INVALID_ORDER_TRANSITION`.

### Paiement (`PaymentStatus`) : une ligne par tentative

| De | Vers | Déclencheur Stripe |
|---|---|---|
| *(création)* | `PENDING` | `POST /orders` ou `POST /orders/{id}/payment-session` |
| `PENDING` | `SUCCEEDED` | `checkout.session.completed` (avec `payment_status = paid`) |
| `PENDING` | `FAILED` | `checkout.session.async_payment_failed` / paiement refusé |
| `PENDING` | `EXPIRED` | `checkout.session.expired` ou expiration de la réservation |

Les remboursements (`Refund`) sont suivis à part. `Order.refundedCents` cumule ceux qui ont réussi.

### Cohérence entre commande et paiement

Ces règles sont vérifiées par des tests et ne doivent jamais être violées :

| # | Invariant |
|---|---|
| I-1 | `Order.status = PENDING_PAYMENT` ⇒ aucun `Payment` `SUCCEEDED`, au plus un `Payment` `PENDING` |
| I-2 | `Order.status ∈ {PAID, PREPARING, SHIPPED, DELIVERED}` ⇒ **exactement un** `Payment` `SUCCEEDED`, avec `amountCents = Order.totalCents` |
| I-3 | `Order.status = CANCELLED` et `paidAt` renseigné ⇒ remboursements réussis = `totalCents` (`refundedCents = totalCents`) |
| I-4 | `Order.status = CANCELLED` et `paidAt` vide ⇒ aucun `Payment` `SUCCEEDED`, stock réintégré (`RELEASE`) |
| I-5 | Un paiement réussi qui arrive sur une commande déjà `CANCELLED` (course avec l'expiration) déclenche un **remboursement automatique**. La commande reste `CANCELLED` |
| I-6 | Un `providerEventId` n'est traité qu'une fois (`PaymentEvent`) |
| I-7 | `0 ≤ refundedCents ≤ totalCents` |

## Évolution du contrat

- Ajouter un champ ou une route : compatible, il suffit d'une MR qui modifie `openapi.yaml` et ce document.
- Renommer, supprimer ou changer un type : non compatible. Il faut prévenir le front dans la MR et livrer les deux dépôts ensemble.
- La version du contrat (`info.version`) suit SemVer : mineure pour un ajout, majeure pour un changement non compatible.


## Filtres du catalogue — US-016

`GET /products` accepte désormais `ingredients`, `origin`, `typeTea`, `howMuchCaffeine`, `moment`, `minPrice` et `maxPrice`, en plus de `page` et `limit`. Les sélections multiples utilisent des paramètres répétés (OU), les critères différents se combinent par ET. Les prix sont en centimes et doivent correspondre à un même format. `GET /products/filters` fournit les choix issus du catalogue complet. La recherche texte `q` (US-014) est décrite dans [CATALOGUE-SEARCH.md](CATALOGUE-SEARCH.md). La recherche par ingrédient (`GET /ingredients`, `ingredientsMatch`, synonymes, US-015) est décrite dans [CATALOGUE-INGREDIENTS.md](CATALOGUE-INGREDIENTS.md).

Exemples, règles et validation : [CATALOGUE-FILTERS.md](CATALOGUE-FILTERS.md). Cette section remplace les anciens paramètres de catalogue proposés dans le tableau de routes. Le contrat OpenAPI 1.2.0 décrit les paramètres réellement implémentés.


## Disponibilité des références — US-004

La disponibilité est calculée à partir du stock des formats de vente. Le catalogue et la fiche exposent `availability` et `isOrderable` pour une unité ; la fiche détaille chaque format. `GET /products/{id}/formats/{formatId}/availability?quantity=1` vérifie une quantité entre 1 et 99, sans réservation. En cas de stock non consultable, l’API retourne `503 STOCK_UNAVAILABLE`.

Le contrôle strict `AvailabilityService.assertOrderable` est exporté pour les futures écritures de panier. Règles, états inconnus et limites : [PRODUCT-AVAILABILITY.md](PRODUCT-AVAILABILITY.md). Contrat OpenAPI 1.3.0.

## Historique des commandes — US-050

`GET /orders` renvoie les seules commandes du client de la session, les plus récentes d'abord (`createdAt` puis `id` décroissants), paginées avec `page` et `limit`. Un historique vide renvoie `200` avec `total: 0` ; une panne renvoie `503 SERVICE_UNAVAILABLE`. `GET /orders/{id}` renvoie le détail gelé ; la commande d'un autre client répond `404`, comme une commande inexistante. Règles, états et tests : [ORDER-HISTORY.md](ORDER-HISTORY.md). Contrat OpenAPI 1.6.0.
