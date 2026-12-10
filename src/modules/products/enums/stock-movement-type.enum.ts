// Nature d'un mouvement de stock (US-005). Les mouvements liés aux commandes
// (réservation, libération, vente, retour : D-011) seront ajoutés avec US-029.
export enum StockMovementType {
  // Stock saisi à la création d'un format
  INITIAL = 'INITIAL',
  // Entrée ou sortie manuelle en back-office, motif obligatoire
  ADJUSTMENT = 'ADJUSTMENT',
}
