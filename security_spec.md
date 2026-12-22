# Security Specification & Invariants (Phase 0)

## 1. Data Invariants
1. **PII Isolation**: User emails and private phone numbers live in `users/{uid}` and are readable only by the owner (`uid == request.auth.uid`) or an `Admin`. Public photographer showcases live in `photographers/{uid}` and expose `businessPhone` only when opted in and permitted.
2. **No Self-Admin Escalation**: Clients and photographers can register only with `role` in `['photographer', 'client']` and `status == 'active'`. Admin privileges require an `admins/{uid}` record or verified bootstrap email (`bodamohamed90301503@gmail.com` with `email_verified == true`).
3. **Private Chat Privacy**: Private `conversations/{conversationId}` and `messages/{messageId}` are strictly readable and writable ONLY by the two listed `participantIds`. Even Admins cannot read private chat transcripts directly; moderation occurs through `reports/{reportId}`.
4. **Dynamic Permissions & Batch Integrity**: Package definitions (`packages`), feature definitions (`feature_definitions`), and batches (`batches`) can only be created/modified by Admins.
5. **Immutable Ownership**: `photographerId`, `authorId`, `clientId`, `senderId`, `createdAt` cannot be altered after creation.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Role Escalation on User Create**: `POST users/attacker` with `{ role: 'admin', status: 'active' }`.
2. **Shadow Field on User Update**: `PATCH users/uid` updating `status: 'suspended'` or `role: 'admin'` by non-admin.
3. **Unverified Admin Email Spoof**: Request with `token.email == 'bodamohamed90301503@gmail.com'` and `token.email_verified == false` writing to `packages/pkg1`.
4. **PII Scraping**: Signed-in non-admin executing `list` on `users`.
5. **Chat Eavesdropping**: Third user (or admin) reading `conversations/conv1` where `uid` is not in `participantIds`.
6. **Unauthorized Package Mutation**: Photographer attempting to create or edit `packages/vip`.
7. **Unauthorized Batch Manipulation**: Photographer creating or editing `batches/batch1`.
8. **Notification Hijack**: User A reading or updating notifications where `recipientId == User B`.
9. **Post Author Spoofing**: User A creating a post with `photographerId: User B`.
10. **Message Sender Spoofing**: Participant A creating a message with `senderId: Participant B`.
11. **Oversized ID Poisoning**: Creating a document with a 200-char ID or invalid characters `../admin`.
12. **Audit Log Tampering**: Non-admin reading or writing `audit_logs`, or anyone deleting `audit_logs`.
