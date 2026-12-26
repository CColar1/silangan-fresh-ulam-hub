/**
 * Single bootstrapped primary owner email matching `firestore.rules`
 * (`isBootstrappedOwner()`). Additional co-owners, admins, and riders are
 * provisioned via revocable `/users/{uid}` RBAC documents (and `/staff_invites`).
 */
export const PRIMARY_OWNER_EMAIL = "colarchrslie@gmail.com";

/**
 * One-time initial co-owner invite auto-provisioned into revocable `/users/{uid}`
 * RBAC on first verified Google Sign-In (recorded in `staff_invites` as claimed
 * so revocation in `/users/{uid}` is always permanent).
 */
export const INITIAL_CO_OWNER_INVITE_EMAIL = "colrchrislie@gmail.com";

export function isBootstrappedOwnerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === PRIMARY_OWNER_EMAIL;
}
