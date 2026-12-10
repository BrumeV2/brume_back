# Archivage de produit — US-082

## Route

Mêmes protections que le reste de `/api/admin/products` : session valide **et rôle ADMIN** (`RolesGuard`). Un client connecté reçoit `403 FORBIDDEN`.

| Méthode | Route | Rôle |
|---|---|---|
| POST | `/api/admin/products/{id}/archive` | retire le produit de la vente (avec un cookie de session : `Origin` autorisée et `X-CSRF-Protection: 1` requis) |

Pas de corps. Réponse `200` : `AdminProductDto` avec `archived: true`, `archivedAt`, `archivedById` et la nouvelle `version`.

| HTTP | Code | Cas |
|---|---|---|
| 200 | — | produit archivé, ou déjà archivé (sans effet) |
| 400 | `VALIDATION_ERROR` | identifiant invalide |
| 401 | `UNAUTHENTICATED` | pas de session |
| 403 | `FORBIDDEN` | rôle ADMIN manquant |
| 403 | `CSRF_INVALID` | session par cookie sans `Origin` autorisée ou sans `X-CSRF-Protection: 1` |
| 404 | `NOT_FOUND` | produit inconnu |

## Transition

- **Traçable** : la ligne produit est verrouillée (`SELECT … FOR UPDATE`), puis `archived`, `archivedAt`, `archivedById` et `version + 1` sont écrits avec une entrée de journal `{ "field": "archived", "from": false, "to": true }` (`GET …/changes`), dans la même transaction. Log applicatif : `Produit archivé id=… version=… par utilisateur=…`.
- **Idempotente** : archiver un produit déjà archivé renvoie `200` avec le produit inchangé, sans nouvelle version ni entrée de journal. De deux archivages simultanés, un seul produit la transition.
- **Sans suppression** : produit, formats (`id`, `sku`, prix, stock), composition, journal des modifications et historique de stock restent en base et lisibles en back-office (`GET /admin/products/{id}`, `…/changes`, `…/stock-movements`). Aucune route ne supprime un produit.
- `archived` **l'emporte sur `published`** : un produit archivé reste `published: true` s'il l'était, mais n'est plus en vente. La règle est centralisée dans `isOnSale()` (`product.entity.ts`) : publié **et** non archivé.
- Pas de désarchivage dans cette story (le contrat n'en prévoit pas). Le PATCH (US-081) et l'ajustement de stock (US-005) restent possibles sur un produit archivé : ils n'ont aucun effet public.

## Effets

| Où | Effet |
|---|---|
| Catalogue, recherche, filtres (`GET /products`) | produit absent ; ses origines et types de thé ne sont plus proposés s'il était le seul |
| Fiche, similaires (`GET /products/{id}`, `…/similar`) | `404 NOT_FOUND` ; jamais proposé comme similaire |
| Référentiel d'ingrédients (`GET /ingredients`) | le produit n'est plus compté |
| Contrôle de disponibilité (`GET /products/{id}/formats/{formatId}/availability`, `assertOrderable`) | `404 NOT_FOUND` |
| Ajout au panier (`POST /cart/items`) | `409 PRODUCT_UNAVAILABLE`, `details: [{ variantId, sku }]` ; rien n'est ajouté |
| Modification d'une ligne existante (`PATCH /cart/items/{id}`) | `409 PRODUCT_UNAVAILABLE` ; la suppression (`DELETE`) reste possible |
| Fusion de panier (`POST /cart/merge`) | la ligne n'est pas importée, avertissement `PRODUCT_UNAVAILABLE` |
| Lecture du panier (`GET /cart`) | la ligne reste affichée, `availability: OUT_OF_STOCK`, avertissement `PRODUCT_UNAVAILABLE` |
| Revalidation (`POST /cart/validate`, US-025) | écart `removed`, avertissement `PRODUCT_UNAVAILABLE`, `status: blocked`, `valid: false` : la commande ne peut pas partir |
| Commandes passées | inchangées (voir ci-dessous) |

Les paniers vivent en cache : ils ne sont pas réécrits à l'archivage, mais **revalidés** à chaque lecture et avant commande. Un panier constitué avant l'archivage est donc bloqué au checkout.

Les mêmes refus s'appliquent désormais à un produit **non publié** (brouillon) : l'ajout au panier et le contrôle de disponibilité ne le vérifiaient pas jusqu'ici.

## Commandes passées

Une commande ne lit pas le catalogue : prix, nom, référence et composition sont copiés dans `OrderItem` (règle du gel, [`DATA-MODEL.md`](DATA-MODEL.md)). L'archivage ne supprime ni ne modifie aucun format : une commande garde la référence (`id`, `sku`) de ce qu'elle a acheté.

> Le module commandes (US-029) n'existe pas encore. Le critère « ancienne commande conservée » est vérifié aujourd'hui par la conservation de toutes les références du produit archivé ; le test e2e de la règle du gel (commander, archiver, relire la commande) sera à ajouter avec US-029.

## Migration

`AddProductArchive1795996800000` ajoute à `products` :

- `archived` (`boolean NOT NULL DEFAULT false`) : les produits existants restent en vente ;
- `archivedAt` (`timestamptz NULL`), avec `CHECK ("archived" = ("archivedAt" IS NOT NULL))` ;
- `archivedById` (`uuid NULL`), FK → `utilisateurs`, `ON DELETE SET NULL`.

## Écarts avec le contrat OpenAPI

- Le contrat décrit `archived` sur `AdminProduct` et `AdminVariant`. L'archivage est ici au niveau du **produit** ; l'archivage d'un seul format (`PATCH /admin/variants/{id}` avec `archived`) n'est pas couvert.
- `archivedAt`, `archivedById` et la réponse idempotente ne figurent pas dans le contrat : à reporter dans `openapi.yaml` (D-018).
- Le filtre `GET /admin/products?archived=` (liste back-office) n'existe pas encore.

## Tests

- Unitaires : `admin-products.service.spec.ts` (`archive` : transition journalisée, idempotence, 404), `entities/product.entity.spec.ts` (`isOnSale`), `cart/cart.service.spec.ts` (bloc « Produit archivé »), `products.service.spec.ts`, `common/filters/api-exception.filter.spec.ts` (détails de `PRODUCT_UNAVAILABLE`).
- HTTP + PostgreSQL : `test/admin-products.e2e-spec.ts`, bloc « US-082 : archivage ». Il couvre : archivage d'un produit présent dans un panier (références, journal et historique conservés, absent du catalogue, fiche/similaires/disponibilité en 404, ajout refusé, ancien panier bloqué) ; archivage répété et concurrent sans effet ; tentatives sans session, par un client, sans CSRF, sans aucune écriture.

```bash
TEST_DB_NAME=brume_admin_products_test npm run test:e2e -- --runInBand test/admin-products.e2e-spec.ts
```

## Reste à faire pour clore la story

- Écran back-office (dépôt front) : action « Archiver » avec confirmation, badge « Archivé ».
- Front client : afficher l'avertissement `PRODUCT_UNAVAILABLE` et proposer de retirer la ligne.
- Revue du code et validation de bout en bout en préproduction.
