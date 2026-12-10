# Tableau de bord administrateur — US-079 (`SCRUM-128 / SCRUM-315`)

Ce document précise le contrat, les définitions métier validées et la gestion des états de la route `GET /api/admin/dashboard`, alignée avec le front (`brume_front` PR #30, `docs/BACK-OFFICE-TABLEAU-DE-BORD.md`).

---

## 1. Endpoint et contrôle d'accès

- **Route** : `GET /api/admin/dashboard?days=14`
- **Paramètre `days`** : entier dans `{7, 14, 30}`, défaut `14` (`400 VALIDATION_ERROR` sinon).
- **Contrôle d'accès** :
  - Sans session valide : `401 UNAUTHENTICATED` (`SessionGuard`).
  - Compte `CUSTOMER` : `403 FORBIDDEN` (`RolesGuard` + `@Roles(Role.ADMIN)`).
  - Compte `ADMIN` actif : `200 OK`.

---

## 2. Période, fuseau et fraîcheur

- La fenêtre observée comprend exactement `days` jours calendaires se terminant aujourd'hui, découpés dans le fuseau **`Europe/Paris`** (`period: { days, start, end, timezone: 'Europe/Paris' }`).
- La réponse fournit :
  - `refreshedAt` : horodatage ISO-8601 UTC de l'appel global ;
  - `measuredAt` sur chaque indicateur : horodatage propre à sa source (`null` si `UNAVAILABLE`).

---

## 3. Trois états strictement distincts par indicateur

Chaque indicateur respecte le contrat `DashboardIndicatorDto`:
- **`AVAILABLE`** : la source a répondu et contient des données (`value !== null`, `reason: null`).
- **`EMPTY`** : la source a répondu, mais aucune activité n'existe sur la période / sélection (`value: null`, `precision: null`, `reason: null`).
- **`UNAVAILABLE`** : la source n'existe pas encore ou est en panne (`value: null`, **jamais `0`**, `measuredAt: null`, `reason` explicite).

En cas de panne d'un agrégat (ex. erreur SQL sur une source), seuls les indicateurs dépendant de cette source basculent en `UNAVAILABLE` : la route reste `200 OK` et les autres indicateurs restent exploitables.

---

## 4. Définitions métier validées des 8 indicateurs

| Indicateur | Unité | Sur période | Règle de calcul validée |
|---|---|---|---|
| `ventes` | `euros TTC` (centimes) | Oui | Somme TTC nette (`totalCents - refundedCents`, bornée à `>= 0`) des commandes payées (`PAID`, `PREPARING`, `SHIPPED`, `DELIVERED` avec `paidAt` renseigné), hors `PENDING_PAYMENT` et hors `CANCELLED`. `precision` : évolution `%` vs période précédente immédiate. |
| `commandes` | `commandes` | Oui | Nombre de commandes payées non annulées sur la période. Un remboursement partiel diminue `ventes` mais ne retire pas la commande de `commandes`. `precision` : panier moyen TTC net. |
| `ventesParJour` | `euros TTC` (centimes) | Oui | Série quotidienne de `start` à `end` (`days` points `{ date, amountCents }`) dans le fuseau `Europe/Paris`, selon la même règle nette que `ventes`. |
| `meilleuresVentes` | `unités` | Oui | Top 5 des produits les plus vendus sur la période en unités commandées (commandes payées non annulées). |
| `aFaire` | `null` | Non | Jusqu'à 10 commandes au statut `PAID` en attente de préparation, des plus anciennes aux plus récentes. |
| `stockBas` | `produits` | Non | Produits **publiés** en rupture (`OUT_OF_STOCK`, stock cumulé = 0) ou en stock bas (`LOW_STOCK`, stock cumulé de 1 à 5), triés par urgence puis stock croissant puis nom, avec le **stock exact**. |
| `abonnes` | `abonnés` | Non | Abonnements TEA-BOX actifs au dernier jour (`UNAVAILABLE` tant que le module abonnements n'est pas déployé). |
| `teaomatic` | `mélanges` | Non | Mélanges TeaOMatic commandés non préparés (`UNAVAILABLE` tant que le module TeaOMatic n'est pas déployé). |
