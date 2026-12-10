export const AUDIT_REDACTED = '[REDACTED]';

const SENSITIVE_KEY_EXACT = new Set([
  'password',
  'passwordhash',
  'newpassword',
  'currentpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'paymenttoken',
  'paymentmethodtoken',
  'clientsecret',
  'stripesecret',
  'stripekey',
  'stripesignature',
  'webhooksecret',
  'paymentsecret',
  'secret',
  'apikey',
  'apisecret',
  'encryptionkey',
  'authorization',
  'cookie',
  'setcookie',
  'cardnumber',
  'pan',
  'cvv',
  'cvc',
  'securitycode',
  'iban',
  'bic',
  'bankaccount',
  'email',
  'recipient',
  'phone',
  'telephone',
  'address',
  'street',
  'postalcode',
  'googlesub',
]);

const MAX_DEPTH = 6;

function isSensitiveAuditKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, '');
  if (SENSITIVE_KEY_EXACT.has(normalized)) {
    return true;
  }
  return (
    normalized.includes('secret') ||
    normalized.includes('password') ||
    normalized.includes('token') ||
    normalized.includes('cookie') ||
    normalized.includes('card') ||
    normalized.includes('cvv') ||
    normalized.includes('cvc') ||
    normalized.includes('iban') ||
    normalized.includes('stripe')
  );
}

export function sanitizeAuditString(raw: string): string {
  return (
    raw
      // Cles et secrets Stripe (sk_live_, sk_test_, rk_, whsec_, pi_..._secret_...)
      .replace(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9_]+\b/gi, AUDIT_REDACTED)
      .replace(/\bwhsec_[A-Za-z0-9_]+\b/gi, AUDIT_REDACTED)
      .replace(/\bpi_[A-Za-z0-9]+_secret_[A-Za-z0-9]+\b/gi, AUDIT_REDACTED)
      // En-tetes Bearer / Basic et cookies applicatifs
      .replace(/\b(Bearer|Basic)\s+[^\s,;'"`]+/gi, `$1 ${AUDIT_REDACTED}`)
      .replace(
        /\b(brume_session|brume_oauth|brume_cart)=([^;\s,&]+)/gi,
        `$1=${AUDIT_REDACTED}`,
      )
      // Numeros de carte bancaire (13 a 19 chiffres)
      .replace(/\b(?:\d[ -]?){13,19}\b/g, AUDIT_REDACTED)
      // Adresses e-mail
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, AUDIT_REDACTED)
  );
}

function sanitizeAuditValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return sanitizeAuditString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value !== 'object') {
    return AUDIT_REDACTED;
  }
  if (depth >= MAX_DEPTH) {
    return '[TRUNCATED]';
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(item, depth + 1, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (isSensitiveAuditKey(key)) {
      output[key] = AUDIT_REDACTED;
    } else {
      output[key] = sanitizeAuditValue(entry, depth + 1, seen);
    }
  }
  return output;
}

export function sanitizeAuditMetadata(
  metadata?: Record<string, unknown>,
): Record<string, unknown> {
  if (!metadata) {
    return {};
  }
  return sanitizeAuditValue(metadata) as Record<string, unknown>;
}
