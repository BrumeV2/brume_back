import {
  AUDIT_REDACTED,
  sanitizeAuditMetadata,
  sanitizeAuditString,
} from './audit-sanitizer';

describe('audit-sanitizer (T-005 — zero secret de paiement)', () => {
  it('masque tous les secrets de paiement, tokens et PII dans les metadonnees', () => {
    const sanitized = sanitizeAuditMetadata({
      actionDetail: 'Remboursement partiel commande BR-2026-000042',
      amountCents: 1290,
      cardNumber: '4242 4242 4242 4242',
      cvv: '123',
      clientSecret: 'pi_3AbCdEf_secret_987654',
      stripeSecretKey: 'sk_live_supersecret12345',
      webhookSecret: 'whsec_1234567890abcdef',
      nested: {
        paymentToken: 'pm_card_visa_secret',
        iban: 'FR7630006000011234567890189',
        email: 'client@brume.test',
        password: 'PasswordSecret123!',
      },
    });

    expect(sanitized.actionDetail).toBe(
      'Remboursement partiel commande BR-2026-000042',
    );
    expect(sanitized.amountCents).toBe(1290);
    expect(sanitized.cardNumber).toBe(AUDIT_REDACTED);
    expect(sanitized.cvv).toBe(AUDIT_REDACTED);
    expect(sanitized.clientSecret).toBe(AUDIT_REDACTED);
    expect(sanitized.stripeSecretKey).toBe(AUDIT_REDACTED);
    expect(sanitized.webhookSecret).toBe(AUDIT_REDACTED);
    expect(sanitized.nested).toEqual({
      paymentToken: AUDIT_REDACTED,
      iban: AUDIT_REDACTED,
      email: AUDIT_REDACTED,
      password: AUDIT_REDACTED,
    });
  });

  it('filtre aussi les secrets de paiement integres dans une chaine libre', () => {
    const raw =
      'Stripe sk_test_abc123XYZ whsec_999aaa pi_12345_secret_abcde carte 4242-4242-4242-4242 email admin@brume.fr';
    const cleaned = sanitizeAuditString(raw);

    expect(cleaned).not.toContain('sk_test_abc123XYZ');
    expect(cleaned).not.toContain('whsec_999aaa');
    expect(cleaned).not.toContain('pi_12345_secret_abcde');
    expect(cleaned).not.toContain('4242-4242-4242-4242');
    expect(cleaned).not.toContain('admin@brume.fr');
  });
});
