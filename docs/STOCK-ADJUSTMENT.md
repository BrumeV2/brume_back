# Gestion du stock — US-005

## Routes

Mêmes protections que le reste de `/api/admin/products` : session valide **et rôle ADMIN** (`RolesGuard`). Un client connecté reçoit `403 FORBIDDEN`.

| Méthode | Route | Rôle |
|---|---|---|
| POST | `/api/admin/products/{id}/formats/{formatId}/stock-adjustments` | entrée ou sortie de stock (avec un cookie de session : `Origin` autorisée et `X-CSRF-Protection: 1` requis) |
| GET | `/api/admin/products/{id}/formats/{formatId}/stock-movements` | historique du format, les 100 mouvements les plus récents d'abord |

Le format doit appartenir au produit, sinon `404`.

## Corps du POST

```json
{ "delta": -2, "reason": "Casse constatée à l'inventaire", "expectedStock": 5 }
```

| Champ | Règle |
|---|---|
| `delta` | **obligatoire**, entier non nul entre −1 000 000 et 1 000 000. Positif = entrée (réception, retour), négatif = sortie (casse, inventaire) |
| `reason` | **obligatoire**, 3 à 200 caractères après suppression des espaces de bord |
| `expectedStock` | facultatif, stock affiché à l'opérateur au moment de la saisie. S'il a changé entre-temps : `409 STOCK_CONFLICT` |

Le stock résultant doit rester entre 0 et 1 000 000.

## Réponse `201`

```json
{
  "productId": "…",
  "formatId": "…",
  "sku": "ASB-BAG-100",
  "stock": 0,
  "availability": "OUT_OF_STOCK",
  "isOrderable": false,
  "movement": {
    "id": "…",
    "type": "ADJUSTMENT",
    "delta": -2,
    "stockAfter": 0,
    "reason": "Casse constatée à l'inventaire",
    "userId": "…",
    "createdAt": "2026-12-10T09:00:00.000Z"
  }
}
```

`availability` et `isOrderable` sont recalculés avec les règles de US-004 ([`PRODUCT-AVAILABILITY.md`](PRODUCT-AVAILABILITY.md)). Le catalogue, la fiche et le contrôle de disponibilité lisent `product_formats.stock` : ils reflètent l'ajustement dès la réponse.

| HTTP | Code | Cas |
|---|---|---|
| 201 | — | ajustement appliqué et historisé |
| 400 | `VALIDATION_ERROR` | `delta` nul, décimal ou hors bornes ; motif absent ou trop court ; champ inconnu ; stock résultant > 1 000 000 (`delta` / `maxStock`) ; identifiant invalide |
| 401 | `UNAUTHENTICATED` | pas de session |
| 403 | `FORBIDDEN` | rôle ADMIN manquant |
| 403 | `CSRF_INVALID` | session par cookie sans `Origin` autorisée ou sans `X-CSRF-Protection: 1` |
| 404 | `NOT_FOUND` | format inconnu ou appartenant à un autre produit |
| 409 | `OUT_OF_STOCK` | la sortie rendrait le stock négatif (`delta` / `nonNegativeStock`) |
| 409 | `STOCK_CONFLICT` | `expectedStock` ne correspond plus au stock actuel : relire puis recommencer |

## Garanties

- **Pas de perte en cas de concurrence** : dans la transaction, la ligne du format est verrouillée (`SELECT … FOR UPDATE`), le nouveau stock est calculé à partir de la valeur en base, puis écrit avec le mouvement. Deux ajustements simultanés s'appliquent l'un après l'autre : une entrée de 5 et une de 7 sur un stock de 3 donnent toujours 15.
- **Jamais de stock négatif** : de deux sorties simultanées de 2 sur un stock de 3, une seule aboutit ; l'autre reçoit `409 OUT_OF_STOCK`.
- **Saisie fondée sur une valeur périmée** : avec `expectedStock`, un opérateur qui corrige un inventaire voit sa saisie refusée si un autre ajustement est passé entre sa lecture et son envoi.
- **Atomicité** : stock et mouvement sont écrits dans la même transaction ; tout refus n'écrit rien.
- **Version produit** : un ajustement de stock ne modifie pas la fiche et n'incrémente pas `products.version`. Le PATCH produit ne peut plus réécrire le stock d'un format existant (voir [`PRODUCT-UPDATE.md`](PRODUCT-UPDATE.md)).
- **Ajustement pendant une modification du produit** : le PATCH sauvegarde les formats qu'il a chargés, stock compris. Il verrouille donc tous les formats du produit (`FOR UPDATE`) **avant** de les lire : il attend la fin d'un ajustement en cours, et les ajustements suivants attendent son commit. Sans ce verrou, un PATCH qui ne change que le nom réécrivait le stock lu avant l'ajustement (perte silencieuse). Ordre des verrous : produit, puis formats ; un ajustement ne verrouille que son format, donc pas d'interblocage.

## Historique

Table `stock_movements`, une ligne par mouvement :

| Colonne | Détail |
|---|---|
| `formatId` | FK → `product_formats`, `ON DELETE CASCADE` |
| `type` | `INITIAL` (stock saisi à la création du format) ou `ADJUSTMENT` |
| `delta` | signé, `CHECK delta <> 0` |
| `stockAfter` | stock après le mouvement, `CHECK >= 0` : l'historique se lit sans recalcul |
| `reason` | `varchar(200)`, obligatoire pour `ADJUSTMENT` (`CHECK`) |
| `userId` | auteur, FK → `utilisateurs`, `ON DELETE SET NULL` |
| `created_at` | horodatage ; index `(formatId, created_at)` |

Un mouvement `INITIAL` est écrit à la création d'un produit (US-080) et à l'ajout d'un format par PATCH (US-081), si le stock initial est positif. Les formats créés avant cette migration n'ont pas de mouvement initial : leur historique commence au premier ajustement, dont `stockAfter` donne la valeur absolue.

Les mouvements liés aux commandes (`RESERVATION`, `RELEASE`, `SALE`, `RETURN`, D-011) seront ajoutés au type avec US-029.

Un log applicatif complète l'historique : `Stock ajusté format=… sku=… delta=… stock=… par utilisateur=…`. Le motif n'y est pas recopié.

## Migration

`AddStockMovements1795996800000` crée le type `stock_movements_type_enum` et la table `stock_movements`. Aucune donnée existante n'est modifiée.

## Écarts avec le contrat OpenAPI

- Route : le contrat prévoit `POST /admin/variants/{id}/stock-adjustments`. Le dépôt n'a pas de ressource `variants` : les variantes sont les formats d'un produit, adressés comme dans la route publique de disponibilité (`/products/{id}/formats/{formatId}/…`).
- Réponse : le contrat renvoie `AdminVariant` ; l'implémentation renvoie `StockLevelDto` (stock exact, disponibilité recalculée et mouvement créé).
- `expectedStock`, `STOCK_CONFLICT` et la route d'historique ne figurent pas dans le contrat : à reporter dans `openapi.yaml` (D-018).

## Tests

- Unitaires : `admin-stock.service.spec.ts`, `dto/stock-adjustment.dto.spec.ts`, `admin-products.service.spec.ts` (stock initial, refus du stock dans le PATCH).
- HTTP + PostgreSQL : `test/admin-products.e2e-spec.ts`, bloc « US-005 : ajustement du stock ». Il couvre : ajustement jusqu'à la rupture puis réapprovisionnement avec historique et disponibilité publique recalculée ; tentatives non autorisées (sans session, client, sans CSRF) sans écriture ; deux entrées concurrentes sans perte ; deux sorties concurrentes sans stock négatif ; deux saisies concurrentes fondées sur le même `expectedStock` ; ajustements lancés en même temps qu'une modification du produit (40 essais, aucune perte) ; validation et appartenance du format ; refus du stock dans le PATCH.

```bash
TEST_DB_NAME=brume_stock_test npm run test:e2e -- --runInBand test/admin-products.e2e-spec.ts
```

## Reste à faire pour clore la story

- Écran back-office (dépôt front) : saisie de l'ajustement et affichage de l'historique.
- Revue du code et validation de bout en bout en préproduction.
