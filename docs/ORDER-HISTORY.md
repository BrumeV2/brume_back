# Historique des commandes — US-050

Le client connecté consulte ses commandes passées, les plus récentes d'abord, puis ouvre le détail de chacune. Contrat partagé : version **1.6.0**.

## Routes

Toutes les routes exigent une session (cookie `brume_session` ou `Authorization: Bearer`). Le propriétaire vient **toujours** de la session : aucune route n'accepte d'identifiant client, et un paramètre inconnu comme `?userId=` est refusé (`400`).

| Méthode | Route | Réponse |
|---|---|---|
| GET | `/api/orders?page=1&limit=20` | 200, `OrderSummaryPage` : les seules commandes du client |
| GET | `/api/orders/{id}` | 200, `Order` : détail lu uniquement dans les données gelées |

`page` ≥ 1 (défaut 1), `limit` entre 1 et 100 (défaut 20), comme le reste de l'API.

### Résumé d'une commande

```json
{
  "data": [
    {
      "id": "d0000000-0000-4000-8000-000000000001",
      "number": "BR-2026-000001",
      "status": "PAID",
      "totalCents": 4660,
      "itemsCount": 3,
      "createdAt": "2026-10-09T14:30:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

- `itemsCount` : nombre d'articles, c'est-à-dire la **somme des quantités** des lignes (2 × thé + 1 × CBD = 3).
- `id` mène au détail `GET /api/orders/{id}` ; les deux réponses partagent `number`, `status`, `totalCents` et `createdAt`.

## Tri et pagination

Tri par `createdAt` décroissant, puis par `id` décroissant quand deux commandes ont le même horodatage. Ce second critère rend l'ordre total : en parcourant les pages, chaque commande apparaît une fois et une seule, y compris les plus anciennes. L'index `IDX_orders_utilisateur_created (utilisateur_id, created_at DESC, id DESC)` sert à la fois le filtre propriétaire et le tri.

Une page au-delà de la dernière renvoie `data: []` avec le `total` réel.

## États distingués

| Situation | Réponse |
|---|---|
| Aucune commande | `200`, `data: []`, `meta.total = 0`, `meta.totalPages = 0` |
| Base indisponible | `503 SERVICE_UNAVAILABLE`, jamais une liste vide ; aucun détail technique exposé |
| Session absente ou invalide | `401 UNAUTHENTICATED` |
| Pagination ou identifiant invalide | `400 VALIDATION_ERROR` |
| Commande d'un autre client | `404 NOT_FOUND`, réponse identique à une commande inexistante |

Le front affiche donc « Aucune commande » uniquement sur un `200` vide, et un message d'erreur avec possibilité de réessayer sur un `503`.

L'accès à la commande d'autrui renvoie `404` plutôt que `403`, comme pour le checkout : l'API ne confirme pas l'existence d'une commande qui n'appartient pas au demandeur.

## Données

Tables `orders` et `order_items` (migration `CreateOrders1797465600000`), conformes à [DATA-MODEL.md](DATA-MODEL.md#commande--orders-photo-figée-au-moment-de-lachat). L'affichage ne lit jamais le catalogue : `order_items.format_id` ne sert qu'à la traçabilité et passe à `NULL` si le format est supprimé.

Cette story ne crée aucune commande. La création (`POST /orders`, US-029) et la génération du numéro `BR-AAAA-NNNNNN` restent à livrer ; d'ici là, les tables sont alimentées uniquement par les tests.

`shipment` vaut toujours `null` dans le détail, jusqu'à l'expédition (US-053).

## Tests

- `src/modules/orders/*.spec.ts` : filtre propriétaire, tri, métadonnées de page, liste vide, propagation d'une panne, mappage du détail.
- `test/orders.e2e-spec.ts` (PostgreSQL réel, `TEST_DB_NAME` se terminant par `_test`) : 23 commandes sur trois ans parcourues page par page et reliées chacune à leur détail ; historique vide ; panne simulée (`503`) ; isolation entre deux clients ; authentification ; validation ; conformité au contrat OpenAPI.
