# NextGen CRM — Security Specification

## Data Invariants
1. Every business record carries an explicit `workspaceId` (`UPSKILLS`, `NEXTGEN`, or `COMMON`) validated server-side in Firestore rules against the authenticated user's profile document (`/users/{uid}`).
2. Regular users cannot assign themselves `SUPER_ADMIN` or `BRAND_ADMIN` roles, nor add unauthorized workspaces to their own profile. Only the bootstrapped verified Super Admin email (`trustpass64@gmail.com`) can bootstrap as `SUPER_ADMIN`.
3. Historical `payments`, `leadActivities`, and `auditLogs` are append-only: updates and deletes are denied to non-admins (and deletes are denied globally to preserve financial/audit integrity).
4. Duplicate financial entries, duplicate lead conversions, and duplicate commission payouts are guarded via transactional `/idempotencyKeys/{keyId}` lock documents.
5. All monetary figures are stored as integer minor units (`*Cents`, `amountCents >= 0`).
6. Document IDs are checked with `isValidId()`, strings carry strict `.size()` bounds, arrays carry bounded `.size()` caps, and timestamps must match `request.time`.

## Adversarial Test Payloads ("Dirty Dozen")
1. **Self-promotion on signup**: User creates `/users/attacker` with `role: "SUPER_ADMIN"` and non-admin email → `PERMISSION_DENIED`.
2. **Spoofed email without verification**: Token with `email: "trustpass64@gmail.com"` and `email_verified: false` attempts Super Admin action → `PERMISSION_DENIED`.
3. **Cross-workspace read**: UpSkills-only employee reads `/projects/{nextgenId}` → `PERMISSION_DENIED`.
4. **Cross-workspace write**: NextGen-only employee writes `/students/{id}` with `workspaceId: "UPSKILLS"` → `PERMISSION_DENIED`.
5. **Shadow field injection**: Authenticated user creates lead with extra field `isApproved: true` → `PERMISSION_DENIED`.
6. **Negative payment amount**: Sales executive creates payment with `amountCents: -5000` → `PERMISSION_DENIED`.
7. **Mutate historical payment**: Employee attempts `update` or `delete` on `/payments/{id}` → `PERMISSION_DENIED`.
8. **Forge audit log actor**: User creates `/auditLogs/{id}` with `actorId: "someone-else"` → `PERMISSION_DENIED`.
9. **Delete audit log**: Even admin attempts `delete` on `/auditLogs/{id}` → `PERMISSION_DENIED`.
10. **ID poisoning**: Client writes document with 256-char or slash-containing ID → `PERMISSION_DENIED`.
11. **Timestamp spoofing**: Client creates lead with backdated `createdAt` not matching `request.time` → `PERMISSION_DENIED`.
12. **Unbounded array DoS**: Client writes document with 50 tags or quotation with 100 items → `PERMISSION_DENIED`.
