# Security Specification (`security_spec.md`)

## 1. Data Invariants
- Every document under `/users/{userId}/meta/{docId}` and `/users/{userId}/scales/{scaleId}` belongs strictly to the authenticated, verified user whose UID equals `{userId}`.
- `ownerId` inside both `UserMeta` and `UserScale` must equal `request.auth.uid` on create and remain immutable (`incoming().ownerId == existing().ownerId`) on update.
- `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on create and update.
- `UserMeta` only allows document ID `'state'` (`docId == 'state'`) and restricts string lengths (`ym` length 7 matching `^\d{4}-\d{2}$`, `ttxt <= 10000`) and array sizes (`order.size() <= 50`).
- `UserScale` validates `isValidId(scaleId)`, restricts string lengths (`name` 1..120, `role <= 16`), and bounds arrays (`emps <= 300`, `hors <= 100`, `shifts <= 100`).
- `allow list` on `/users/{userId}/scales/{scaleId}` explicitly verifies `isOwner(userId) && isVerified() && resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Payloads (Adversarial Checks)
1. Unauthenticated read/write on `/users/u1/meta/state` -> `PERMISSION_DENIED`.
2. Unverified email (`email_verified: false`) write on `/users/u1/meta/state` -> `PERMISSION_DENIED`.
3. Cross-user read on `/users/u2/scales/sc_1` by `u1` -> `PERMISSION_DENIED`.
4. Identity spoofing on create (`ownerId: "u2"` inside `/users/u1/scales/sc_1`) -> `PERMISSION_DENIED`.
5. Shadow field injection (`isAdmin: true`) on `UserMeta` create -> `PERMISSION_DENIED` (blocked by `hasOnly`).
6. Shadow field injection (`extraFlag: true`) on `UserScale` update -> `PERMISSION_DENIED` (blocked by `affectedKeys().hasOnly`).
7. Immutable `ownerId` mutation on update -> `PERMISSION_DENIED`.
8. Immutable `createdAt` mutation on update -> `PERMISSION_DENIED`.
9. Forged client `updatedAt` timestamp (`!= request.time`) -> `PERMISSION_DENIED`.
10. Oversized / invalid `scaleId` path variable (e.g. `../admin` or 200+ chars) -> `PERMISSION_DENIED`.
11. Unbounded `emps` array (> 300 items) or invalid `ym` format (`"2026-13"` or `"abc"`) -> `PERMISSION_DENIED`.
12. Unscoped `list` query by another user on `/users/u2/scales` -> `PERMISSION_DENIED`.
