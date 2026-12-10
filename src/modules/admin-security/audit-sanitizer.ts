export const AUDIT_REDACTED = '[REDACTED]';

// Clés comparées en minuscules, sans tiret ni underscore
const SENSITIVE_KEY =
  /secret|password|token|cookie|card|cvv|cvc|iban|stripe|^(?:apikey|encryptionkey|authorization|pan|securitycode|bic|bankaccount|email|recipient|phone|telephone|address|street|postalcode|googlesub)$/;

export function sanitizeAuditString(raw: string): string {
  return (
    raw
      // Clés et secrets Stripe
      .replace(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9_]+\b/gi, AUDIT_REDACTED)
      .replace(/\bwhsec_[A-Za-z0-9_]+\b/gi, AUDIT_REDACTED)
      .replace(/\bpi_[A-Za-z0-9]+_secret_[A-Za-z0-9]+\b/gi, AUDIT_REDACTED)
      // En-têtes d'authentification et cookies applicatifs
      .replace(/\b(Bearer|Basic)\s+[^\s,;'"`]+/gi, `$1 ${AUDIT_REDACTED}`)
      .replace(
        /\b(brume_session|brume_oauth|brume_cart)=([^;\s,&]+)/gi,
        `$1=${AUDIT_REDACTED}`,
      )
      // Numéros de carte bancaire (13 à 19 chiffres)
      .replace(/\b(?:\d[ -]?){13,19}\b/g, AUDIT_REDACTED)
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, AUDIT_REDACTED)
  );
}

export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> = {},
): Record<string, unknown> {
  const json = JSON.stringify(metadata, (key, value: unknown) => {
    if (SENSITIVE_KEY.test(key.toLowerCase().replace(/[-_]/g, '')))
      return AUDIT_REDACTED;
    return typeof value === 'string' ? sanitizeAuditString(value) : value;
  });
  return JSON.parse(json) as Record<string, unknown>;
}
