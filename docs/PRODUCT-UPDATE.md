# Modification de produit — US-081

## Routes

Toutes les routes `/api/admin/products` exigent une session valide **et le rôle ADMIN** (`RolesGuard` + `@Roles(Role.ADMIN)` sur `AdminProductsController`). Un client connecté reçoit `403 FORBIDDEN`.

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/admin/products/{id}` | détail back-office, brouillon compris, avec la `version` courante |
| PATCH | `/api/admin/products/{id}` | modification (avec un cookie de session : `Origin` autorisée et `X-CSRF-Protection: 1` requis) |
| GET | `/api/admin/products/{id}/changes` | journal des modifications, les 100 plus récentes d'abord |

## Corps du PATCH

```json
{
  "version": 3,
  "name": "Assam Bergamote Royal",
  "ingredientIds": ["<uuid base>", "<uuid bergamote>"],
  "formats": [
    { "id": "<uuid format existant>", "price": 1390 },
    { "sku": "ASB-TIN-500", "packaging": "tin", "quantity": 500, "price": 4900 }
  ]
}
```

| Champ | Règle |
|---|---|
| `version` | **obligatoire** : la version lue via GET. Périmée : `409 VERSION_CONFLICT` |
| `name`, `howMuchCaffeine`, `moment`, `published` | facultatifs ; absents = inchangés ; `null` refusé |
| `description`, `origin`, `typeTea`, `image` | facultatifs ; `null` ou chaîne vide = valeur effacée |
| `ingredientIds` | facultatif ; **remplace** toute la composition (1 à 50 UUID existants, sans doublon) |
| `formats` | facultatif ; 1 à 20 entrées, voir ci-dessous |

Mêmes bornes qu'à la création (voir [`PRODUCT-CREATION.md`](PRODUCT-CREATION.md)). Contrairement à la création, le PATCH n'a **aucune valeur par défaut** : un champ absent n'est jamais réécrit (`published` ne repasse pas à `false`).

### Formats

- **Avec `id`** : modifie ce format du produit. Les champs absents restent inchangés. La référence (`sku`) **ne se modifie pas** : si elle est envoyée, elle doit être identique (sinon `400`, `formats.N.sku` / `immutable`).
- **Stock d'un format existant** : depuis US-005, il ne se modifie plus par le PATCH mais par un ajustement journalisé (voir [`STOCK-ADJUSTMENT.md`](STOCK-ADJUSTMENT.md)). Renvoyer la valeur actuelle reste permis ; une autre valeur donne `400`, `formats.N.stock` / `useStockAdjustment`. Le stock d'un **nouveau** format reste saisi ici (stock initial).
- **Sans `id`** : ajoute un format (`sku`, `packaging`, `quantity`, `price` obligatoires ; `stock` vaut 0 par défaut).
- **Un format absent de la liste reste inchangé.** Le PATCH ne supprime jamais de format : retirer un produit de la vente relève de l'archivage (US-082, [`PRODUCT-ARCHIVE.md`](PRODUCT-ARCHIVE.md)).
- Le couple `packaging` + `quantity` doit rester distinct sur l'ensemble des formats du produit après modification. Échanger les grammages de deux formats dans une même requête est permis : la contrainte `UQ_product_formats_packaging_quantity` est vérifiée au commit (`DEFERRABLE INITIALLY DEFERRED`).

## Réponses

| HTTP | Code | Cas |
|---|---|---|
| 200 | — | `AdminProductDto` à jour, avec la nouvelle `version` |
| 400 | `VALIDATION_ERROR` | champ invalide (`formats.0.price`), champ inconnu, ingrédient introuvable (`ingredientIds` / `exists`), format d'un autre produit (`formats.N.id` / `exists`), référence modifiée (`formats.N.sku` / `immutable`), stock modifié (`formats.N.stock` / `useStockAdjustment`), couple répété (`formats` / `uniquePackagingQuantity`) |
| 401 | `UNAUTHENTICATED` | pas de session |
| 403 | `FORBIDDEN` | rôle ADMIN manquant |
| 403 | `CSRF_INVALID` | session par cookie sans `Origin` autorisée ou sans `X-CSRF-Protection: 1` (non exigé avec un token Bearer) |
| 404 | `NOT_FOUND` | produit inconnu |
| 409 | `VERSION_CONFLICT` | produit modifié entre-temps : recharger (GET) puis recommencer |
| 409 | `VALIDATION_ERROR` | référence d'un nouveau format déjà utilisée (`formats.N.sku` / `unique`) |

## Garanties

- **Concurrence optimiste** : dans la transaction, la ligne produit est verrouillée (`SELECT … FOR UPDATE`) puis sa `version` est comparée à celle reçue. De deux modifications fondées sur la même version, une seule aboutit ; l'autre reçoit `409 VERSION_CONFLICT`.
- **Atomicité** : produit, formats, composition et journal sont écrits dans une seule transaction. Tout refus annule l'ensemble : jamais de mise à jour partielle.
- **Version** : chaque modification effective incrémente `products.version` (`CHECK version >= 1`). Une requête qui ne change rien ne crée ni version ni entrée de journal.
- **Catalogue** : les routes publiques lisent l'état courant ; nouveau prix et nouvelle composition y sont visibles immédiatement. Le panier recalcule ses prix à chaque lecture (D-017).
- **Commandes passées** : une commande ne lit pas le catalogue. Prix, nom, référence et composition sont copiés dans `OrderItem` au moment de l'achat (règle du gel, [`DATA-MODEL.md`](DATA-MODEL.md)). Côté produit, US-081 garantit ce dont une commande a besoin pour rester traçable : **l'`id` et le `sku` d'un format ne changent jamais et aucun format n'est supprimé**.

  > Le module commandes (US-029) n'existe pas encore. Le critère « ancienne commande inchangée » est vérifié aujourd'hui par la stabilité des formats ; le test e2e de la règle du gel (créer une commande, modifier le produit, relire la commande) sera à ajouter avec US-029.

## Journal

Table `product_changes`, une ligne par version produite :

| Colonne | Détail |
|---|---|
| `productId` | FK → `products`, `ON DELETE CASCADE` |
| `userId` | auteur, FK → `utilisateurs`, `ON DELETE SET NULL` |
| `version` | version du produit après la modification ; `UNIQUE (productId, version)` |
| `changes` | jsonb : `[{ field, from, to }]` |
| `created_at` | horodatage |

Les formats sont désignés par leur référence : `formats.ASB-BAG-100.price` pour un champ modifié, `formats.ASB-TIN-500` (avec `from: null`) pour un format ajouté. La composition apparaît sous `ingredientIds` (listes triées). L'image n'est jamais recopiée : seule l'entrée `{ "field": "image" }` signale son changement.

Un log applicatif complète le journal : `Produit modifié id=… version=… champs=… par utilisateur=…`. Le corps de la requête et l'image ne sont pas journalisés.

## Migration

`AddProductUpdate1795824000000` :

- ajoute `products.version` (`integer NOT NULL DEFAULT 1`, `CHECK >= 1`) : les produits existants démarrent en version 1 ;
- crée `product_changes` ;
- remplace la contrainte anonyme `UQ_b9b5ec42752bbbc7ac4e510532e` par `UQ_product_formats_packaging_quantity`, différée au commit.

## Écarts avec le contrat OpenAPI

Le contrat sépare la modification de la fiche (`PATCH /admin/products/{id}`) et celle des variantes (`PATCH /admin/variants/{id}`). L'implémentation accepte les formats dans le PATCH produit pour que prix et composition soient modifiés **ensemble, sous une seule version et dans une seule transaction**. Le contrat ne décrit pas non plus `version`, `VERSION_CONFLICT` ni `GET /admin/products/{id}/changes` : à reporter dans `openapi.yaml` (D-018).

## Tests

- Unitaires : `admin-products.service.spec.ts` (`update`), `dto/update-product.dto.spec.ts`, `product-changes.spec.ts`, `common/guards/roles.guard.spec.ts`.
- HTTP + PostgreSQL : `test/admin-products.e2e-spec.ts`, bloc « US-081 : modification ». Il couvre : prix et composition visibles au catalogue avec formats stables et journal, deux modifications concurrentes (une seule aboutit), version périmée, valeurs invalides sans aucune écriture, ajout de format et échange de grammages, requête sans changement, session, CSRF, rôle ADMIN et 404.

```bash
TEST_DB_NAME=brume_admin_products_test npm run test:e2e -- test/admin-products.e2e-spec.ts
```
