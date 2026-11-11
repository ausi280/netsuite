/**
 * The two most dangerous write actions in the app - charging a domiciled card ("Cobrar" on Pagos,
 * paymentsChargeController.ts) and editing app_pricing discounts ("Descuentos por años",
 * adminController.ts) - are limited to these named people only, per explicit instruction. This is
 * deliberately NOT a grantable permission and NOT implied by super admin: no one can give it to
 * themselves (or anyone else) from the Admin usuarios screen. Matched against the verified Entra
 * token's preferred_username (req.auditUser.username), case-insensitively.
 */
const SENSITIVE_ACTION_EMAILS = new Set(['consultor.isidro.aguirre@cryoholdco.com', 'elizabeth.gomez@cryoholdco.com']);

export function isSensitiveActionAllowed(email: string | null | undefined): boolean {
  return Boolean(email && SENSITIVE_ACTION_EMAILS.has(email.trim().toLowerCase()));
}
