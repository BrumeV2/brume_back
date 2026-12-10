# Protection des opérations administrateur et traçabilité (T-005)

Ce document décrit le contrôle d'accès back-office, la matrice de droits, le journal d'audit persistant et les procédures d'accès initial et de révocation administrateur (`SCRUM-49 / SCRUM-147`).

---

## 1. Matrice des droits par domaine

Les permissions back-office sont centralisées dans `src/common/security/admin-permissions.ts` (`AdminPermission` et `ROLE_PERMISSIONS`) et vérifiées côté API via `SessionGuard` (authentification globale), `RolesGuard` (`@Roles(Role.ADMIN)`) et `PermissionsGuard` (`@RequirePermissions(...)`).

| Domaine | Permissions | `CUSTOMER` | `ADMIN` |
|---|---|---|---|
| **Catalogue** | `CATALOG_READ`, `CATALOG_WRITE` | Refusé (`403`) | Autorisé |
| **Stock** | `STOCK_READ`, `STOCK_ADJUST` | Refusé (`403`) | Autorisé |
| **Commandes** | `ORDERS_READ`, `ORDERS_MANAGE` | Refusé (`403`) | Autorisé |
| **Remboursements** | `REFUNDS_CREATE` | Refusé (`403`) | Autorisé |
| **Utilisateurs & droits admin** | `USERS_READ`, `USERS_MANAGE`, `ADMIN_ACCESS_MANAGE` | Refusé (`403`) | Autorisé |
| **Contenu & communications** | `CONTENT_READ`, `CONTENT_WRITE` | Refusé (`403`) | Autorisé |
| **Audit** | `AUDIT_READ` | Refusé (`403`) | Autorisé |

Règles d'application côté API :
- Toute route `/api/admin/**` exige une session valide en base (cookie `brume_session` ou `Authorization: Bearer`) ; à défaut, l'API renvoie `401 UNAUTHENTICATED`.
- Toute mutation authentifiée par cookie exige `Origin` autorisé et `X-CSRF-Protection: 1` (`403 CSRF_INVALID` sinon).
- Un compte `CUSTOMER` (ou bloqué) appelant une route `/api/admin/**` est refusé en `403 FORBIDDEN` (ou `403 ADMIN_REQUIRED` sur `/api/admin/mails`).

---

## 2. Journal d'audit des modifications sensibles (`admin_audit_logs`)

Chaque opération administrateur sensible est consignée durablement dans la table `admin_audit_logs` (migration `CreateAdminAuditLogs1795910400000`) via `AdminAuditService.record(...)`, dans la même transaction métier lorsque disponible :

| Champ | Contenu |
|---|---|
| `id` | UUID de l'entrée d'audit. |
| `created_at` | Horodatage UTC de l'opération. |
| `actor_id` / `actor_type` | UUID de l'administrateur auteur (`ADMIN`) ou `null` pour une opération CLI serveur (`CLI_SYSTEM`). |
| `action` | Code d'action stable (`PRODUCT_CREATED`, `PRODUCT_UPDATED`, `ADMIN_ROLE_GRANTED`, `ADMIN_ROLE_REVOKED`, `CONTENT_MAIL_QUEUED`, `CONTENT_MAIL_RETRIED`, etc.). |
| `resource_type` / `resource_id` | Type et identifiant de l'objet ciblé (`product`, `stock`, `order`, `refund`, `user`, `content`, `mail`, `admin_access`). |
| `metadata` | Contexte métier minimal (champs modifiés, version, nombre de sessions révoquées), **automatiquement filtré** par `audit-sanitizer.ts`. |
| `request_id` | Corrélation avec `X-Request-ID` lorsque l'opération provient d'une requête HTTP. |

### Garantie zéro secret de paiement

`sanitizeAuditMetadata` remplace systématiquement par `[REDACTED]` tout secret de paiement ou donnée sensible (numéros de carte, CVV/CVC, IBAN, clés/secrets Stripe `sk_live_`, `sk_test_`, `whsec_`, `pi_..._secret_...`, `clientSecret`, mots de passe, tokens, cookies, adresses e-mail).

### Consultation du journal

`GET /api/admin/audit-logs?page=1&limit=20&resourceType=product&action=PRODUCT_UPDATED&actorId=<uuid>` (réservé `ADMIN` + `AUDIT_READ`).

---

## 3. Accès initial administrateur et révocation

Aucune route publique ne permet de s'attribuer le rôle `ADMIN`. L'accès initial se fait exclusivement côté serveur via CLI.

### Accès initial (bootstrap serveur)

1. L'administrateur crée son compte normalement (Google SSO ou inscription email + confirmation).
2. Un opérateur serveur promeut ce compte :
   ```bash
   # En local
   npm run admin:grant -- admin@brume.fr

   # Via Docker
   docker compose exec api npm run admin:grant -- admin@brume.fr
   ```
3. Le compte passe en `Role.ADMIN` et l'opération est consignée dans `admin_audit_logs` (`actorType: 'CLI_SYSTEM'`, `action: 'ADMIN_ROLE_GRANTED'`).

### Attribution et révocation depuis l'API back-office

- `GET /api/admin/users/admins` : liste les comptes administrateur (`USERS_READ`).
- `POST /api/admin/users/:id/grant-admin` : promeut un compte actif (`ADMIN_ACCESS_MANAGE`).
- `POST /api/admin/users/:id/revoke-admin` : révoque un administrateur (`ADMIN_ACCESS_MANAGE`).
- En urgence serveur : `npm run admin:revoke -- ancien-admin@brume.fr`.

### Effet immédiat d'une révocation

Dans une seule transaction atomique :
1. Vérification qu'au moins un autre administrateur `ACTIVE` subsiste (sinon refus `409 LAST_ADMIN_PROTECTED` pour éviter tout verrouillage du back-office).
2. Passage immédiat de `role` de `ADMIN` à `CUSTOMER`.
3. **Révocation immédiate de toutes les sessions actives** (`sessions.revoked_at = now()`) du compte ciblé : tout cookie `brume_session` ou `Bearer` token déjà émis devient inutilisable immédiatement (`401 UNAUTHENTICATED`), et une reconnexion ultérieure donne un compte `CUSTOMER` refusé en `403 FORBIDDEN` sur `/api/admin/**`.
4. Consignation dans `admin_audit_logs` (`ADMIN_ROLE_REVOKED`, incluant `revokedSessionsCount`).

---

## 4. Décisions d'architecture et points à confirmer (PO / Sécurité)

- **Rôles MVP** : 2 rôles (`CUSTOMER`, `ADMIN`) avec une matrice de permissions granulaires (`AdminPermission`) déjà prête à accueillir des sous-rôles (ex. `OPERATIONS`, `CATALOG_EDITOR`, `SUPPORT`) sans modifier les contrôleurs.
- **Authentification renforcée administrateur (à confirmer avant mise en production)** :
  - Mesures déjà actives : vérification session + rôle + statut en base à chaque requête, révocation immédiate des sessions à la rétrogradation, protection CSRF + `Origin` stricte, limitation de débit (`AuthThrottleGuard`), tokens opaques hashés SHA-256.
  - Renforcement recommandé pour la production : imposer un second facteur (Google Workspace avec 2FA obligatoire ou MFA TOTP dédié pour `Role.ADMIN`) et une durée de session réduite pour les administrateurs.
