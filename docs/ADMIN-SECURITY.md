# Protection des opérations administrateur et traçabilité (T-005)

## Droits par domaine

Deux rôles au MVP. Toute route `/api/admin/**` passe par `SessionGuard` (session valide et compte actif, vérifiés en base à chaque requête) puis par une garde de rôle : `@Roles(Role.ADMIN)` + `RolesGuard`, ou `MailAdminGuard` pour les emails.

| Domaine | Opérations | `CUSTOMER` | `ADMIN` |
|---|---|---|---|
| Catalogue | créer, lire, modifier un produit | Refusé (`403`) | Autorisé |
| Stock | lire, ajuster | Refusé (`403`) | Autorisé |
| Commandes | lire, traiter | Refusé (`403`) | Autorisé |
| Remboursements | créer | Refusé (`403`) | Autorisé |
| Utilisateurs | lire, gérer, attribuer ou révoquer `ADMIN` | Refusé (`403`) | Autorisé |
| Contenu et emails | lire, envoyer, relancer | Refusé (`403`) | Autorisé |
| Journal d'audit | lire | Refusé (`403`) | Autorisé |

Une nouvelle route d'administration doit porter `@Roles(Role.ADMIN)` et `@UseGuards(RolesGuard)`. Des permissions plus fines ne seront utiles que si un troisième rôle est décidé.

## Journal d'audit

`AdminAuditService.record(...)` écrit dans `admin_audit_logs` l'auteur, la date, l'action, l'objet et un contexte minimal. Pour les produits et les droits, l'écriture partage la transaction métier : pas de modification sans trace.

`audit-sanitizer.ts` remplace par `[REDACTED]` les secrets de paiement, jetons, mots de passe et données personnelles.

Consultation : `GET /api/admin/audit-logs?page=1&limit=20&resourceType=product&action=PRODUCT_UPDATED&actorId=<uuid>`.

## Accès initial et révocation

Aucune route publique ne donne le rôle `ADMIN`. La personne crée son compte normalement, puis un opérateur le promeut sur le serveur :

```bash
npm run admin:grant -- admin@brume.fr                              # local
docker compose exec api npm run admin:grant:prod -- admin@brume.fr # image de production
```

`admin:revoke` et `admin:revoke:prod` font l'inverse. Depuis le back-office : `GET /api/admin/users/admins`, `POST /api/admin/users/:id/grant-admin` et `POST /api/admin/users/:id/revoke-admin`.

Une révocation repasse le compte en `CUSTOMER` et coupe toutes ses sessions dans la même transaction. Le dernier administrateur actif ne peut pas être révoqué (`409 LAST_ADMIN_PROTECTED`).

## À confirmer (PO / Sécurité)

Authentification renforcée des administrateurs avant la production : second facteur et durée de session réduite.
