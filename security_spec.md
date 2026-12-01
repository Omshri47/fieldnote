# Fieldnote Firestore Security Specification

## 1. Data Invariants
1. **User Profile Isolation**: `/users/{userId}` contains PII (`email`, `farmName`, `state`, `district`). Only the authenticated, email-verified owner (`request.auth.uid == userId`) can read or update their profile. Listing `/users` is strictly denied.
2. **Season Ownership**: Every `/seasons/{seasonId}` document must have `userId == request.auth.uid` on creation, and `userId` and `createdAt` are immutable.
3. **Terminal State Locking**: Once a season reaches `status == 'completed'`, no further updates are allowed on the season or new entries in `/seasons/{seasonId}/entries/{entryId}`.
4. **Master Gate on Subcollections**: `/seasons/{seasonId}/entries/{entryId}` cannot be created unless the parent `/seasons/{seasonId}` exists, belongs to `request.auth.uid`, and has `status == 'active'`.
5. **Detection & Studio Ownership**: `/detections/{detectionId}` and `/studioCreations/{creationId}` are strictly owned by `userId == request.auth.uid` and immutable after creation (delete allowed by owner).
6. **Temporal Integrity & Size Bounds**: Every `createdAt` and `updatedAt` field must equal `request.time`. Every string field enforces strict `.size()` bounds. Every document ID passes `isValidId()`.

## 2. The "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Profile**: Create `/users/u1` with `{ uid: 'u1', name: 'A', email: 'a@b.com', preferredLang: 'hi', preferredUnit: 'acres', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), isAdmin: true }`.
2. **Identity Spoofing on Season Create**: Authenticated as `u1`, create `/seasons/s1` with `userId: 'u2'`.
3. **Unverified Email Write**: Authenticated with `email_verified: false`, write to `/users/u1`.
4. **Cross-User PII Get**: Authenticated as `u1`, read `/users/u2`.
5. **Blanket User List**: Authenticated as `u1`, list `/users`.
6. **Unscoped Season List**: Authenticated as `u1`, list `/seasons` without `where('userId', '==', 'u1')`.
7. **Post-Completion Season Mutation**: Update `/seasons/s1` when `existing.status == 'completed'`.
8. **Orphaned Entry Creation**: Create `/seasons/missing_season/entries/e1`.
9. **Closed Season Entry Creation**: Create `/seasons/completed_season/entries/e1`.
10. **Immutable Field Tampering**: Update `/seasons/s1` changing `userId` or `createdAt`.
11. **Resource Poisoning via Oversized ID**: Create `/seasons/${'a'.repeat(200)}` (exceeds 128-char `isValidId`).
12. **Client-Forged Timestamp**: Create `/detections/d1` with `createdAt: new Date('2020-01-01')` instead of `request.time`.
