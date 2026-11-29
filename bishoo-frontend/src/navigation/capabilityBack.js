/**
 * Where Back goes from a capability screen (selling, POS, transport, ...).
 * A business context returns to that business's hub; a personal account
 * returns to the profile. Nothing is inferred: the business must be the
 * active context's own businessId.
 */
export const capabilityBackTarget = (activeContext) =>
  activeContext?.identityType === 'BUSINESS' && activeContext?.businessId != null
    ? `BusinessHome-${Number(activeContext.businessId)}`
    : 'MyProfile';
