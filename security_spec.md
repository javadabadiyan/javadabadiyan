# Security Specification — Javad Abadian Music Platform

## Data Invariants
1. Only a verified admin (`javadabadiyangoshi@gmail.com` with `email_verified == true` or a document under `/admins/{uid}`) may create, edit, or delete tracks and artist profile metadata.
2. Public visitors can only read published tracks (`published == true`), visible guestbook entries (`visible == true`), artist profile, and comments belonging to existing published tracks.
3. Comments and guestbook entries require a signed-in user with `email_verified == true`, strictly binding `authorId == request.auth.uid` and `createdAt == request.time`.
4. Track likes are deduplicated at `/tracks/{trackId}/likes/{userId}` and must update parent `likesCount` atomically by exactly +1 on create and -1 on delete.
5. Private user emails live strictly inside `/users/{userId}` and can only be read/written by `uid == request.auth.uid`.
6. Document IDs must match `^[a-zA-Z0-9_\-]+$` and stay within 128 characters.

## Dirty Dozen Adversarial Payloads
1. **Non-admin track creation**: Regular user writes `/tracks/hack1` -> `PERMISSION_DENIED`.
2. **Unverified admin spoof**: Token email `javadabadiyangoshi@gmail.com` with `email_verified: false` writes `/tracks/t1` -> `PERMISSION_DENIED`.
3. **Ghost field / shadow update**: Signed-in user creates comment with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
4. **Identity spoofing in comment**: User `uidA` creates comment with `authorId: "uidB"` -> `PERMISSION_DENIED`.
5. **Orphan comment**: User creates comment under non-existent track `/tracks/missing/comments/c1` -> `PERMISSION_DENIED`.
6. **Future timestamp forgery**: User creates comment with client timestamp `createdAt: 2099-01-01` -> `PERMISSION_DENIED`.
7. **Unbounded text poisoning**: User submits comment with 1500-char `text` -> `PERMISSION_DENIED`.
8. **ID poisoning**: Client writes `/guestbook/${'a'.repeat(200)}` -> `PERMISSION_DENIED`.
9. **Like count manipulation**: User updates `tracks/t1` with `likesCount: +999` -> `PERMISSION_DENIED`.
10. **Cross-user like deletion**: User `uidA` deletes `/tracks/t1/likes/uidB` -> `PERMISSION_DENIED`.
11. **PII leak attempt**: User `uidA` reads `/users/uidB` -> `PERMISSION_DENIED`.
12. **Draft track leak**: Unauthenticated user queries `/tracks` without `published == true` -> `PERMISSION_DENIED`.
