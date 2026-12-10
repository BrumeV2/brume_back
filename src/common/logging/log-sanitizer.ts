export const REDACTED = '[REDACTED]';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'newpassword',
  'currentpassword',
  'oldpassword',
  'passphrase',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'csrftoken',
  'tokenhash',
  'resettoken',
  'confirmationtoken',
  'authorization',
  'cookie',
  'setcookie',
  'secret',
  'apikey',
  'apisecret',
  'clientsecret',
  'encryptionkey',
  'privatekey',
  'codeverifier',
  'nonce',
  'email',
  'useremail',
  'recipient',
  'phone',
  'telephone',
  'phonenumber',
  'mobile',
  'firstname',
  'lastname',
  'fullname',
  'birthdate',
  'dateofbirth',
  'address',
  'street',
  'addressline1',
  'addressline2',
  'postalcode',
  'zipcode',
  'from',
  'to',
]);

const MAX_DEPTH = 6;
const MAX_STACK_FRAMES = 15;

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, '');
  if (SENSITIVE_KEYS.has(normalized)) {
    return true;
  }
  return (
    normalized.includes('password') ||
    normalized.includes('secret') ||
    normalized.includes('token') ||
    normalized.includes('cookie') ||
    normalized.includes('apikey')
  );
}

export function sanitizeString(value: string): string {
  return (
    value
      // En-têtes d'authentification Bearer / Basic
      .replace(/\b(Bearer|Basic)\s+[^\s,;'"`]+/gi, `$1 ${REDACTED}`)
      // Cookies applicatifs Brume
      .replace(
        /\b(brume_session|brume_oauth|brume_cart)=([^;\s,&]+)/gi,
        `$1=${REDACTED}`,
      )
      // Paramètres sensibles en query string ou paires clé=valeur / clé:valeur
      .replace(
        /([?&]|^|[\s,;])(password|passwd|newPassword|currentPassword|token|access_token|refresh_token|secret|api_key|apiKey|authorization|cookie|code_verifier|state|email|phone)(\s*[=:]\s*)([^\s&;,)'"`]+)/gi,
        `$1$2$3${REDACTED}`,
      )
      // Paramètre OAuth ?code=... ou &code=... uniquement en query string
      .replace(/([?&]code=)([^&\s]+)/gi, `$1${REDACTED}`)
      // Adresses e-mail (données personnelles)
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, REDACTED)
  );
}

export function sanitizeValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return sanitizeString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
    };
  }
  if (typeof value !== 'object') {
    if (typeof value === 'bigint' || typeof value === 'symbol') {
      return value.toString();
    }
    return '[UNSERIALIZABLE]';
  }
  if (depth >= MAX_DEPTH) {
    return '[TRUNCATED]';
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (isSensitiveKey(key)) {
      output[key] = REDACTED;
    } else {
      output[key] = sanitizeValue(entry, depth + 1, seen);
    }
  }
  return output;
}

export function sanitizeStack(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) {
    return undefined;
  }
  const hasDatabaseDriverError = Boolean(
    (error as { driverError?: unknown }).driverError,
  );
  const lines = error.stack.split('\n');
  // Ne jamais reproduire le message brut d'une erreur SQL pouvant contenir des valeurs.
  const header = hasDatabaseDriverError
    ? error.name
    : sanitizeString(lines[0] ?? error.name);
  const frames = lines
    .slice(1, 1 + MAX_STACK_FRAMES)
    .map((line) => sanitizeString(line));
  return [header, ...frames].join('\n');
}
