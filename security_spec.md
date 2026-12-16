# Security Specification — Pixel Rifa PC

## 1. Data Invariants
1. **No PII on Public Board**: `/raffle/main` and `/tickets/{ticketId}` never contain phone numbers, email addresses, or user UIDs.
2. **Buyer PII Isolation**: `/reservations/{reservationId}` stores `whatsapp` and `buyerEmail` and is strictly readable only by `buyerUid == request.auth.uid` or `isAdmin()`.
3. **Immutable Ticket Numbering**: Ticket IDs must be strictly `"001"`–`"120"` matching `number` (1..120). Non-admins cannot mark a ticket as `paid` or overwrite an already `reserved` or `paid` ticket.
4. **Atomic Reservation Sync**: A non-admin creating or updating a `/tickets/{ticketId}` to `reserved` MUST atomically create the referenced `/reservations/{reservationId}` owned by `request.auth.uid` in the same batch (`existsAfter` + `getAfter`).
5. **Admin-Only Draw & Payout Control**: Only `isAdmin()` (verified `gmurcia@unal.edu.co` or `/admins/{uid}`) can modify `/raffle/main`, spin the live roulette, set winners, confirm payments (`paid`), or cancel reservations.
6. **Verified Identity & Strict Timestamps**: All writes require `request.auth != null && request.auth.token.email_verified == true` and `request.time` validation on `createdAt`/`updatedAt`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unverified email spoofing `gmurcia@unal.edu.co` (`email_verified: false`) writing `/raffle/main` -> `PERMISSION_DENIED`.
2. Non-admin updating `/tickets/007` directly to `status: "paid"` -> `PERMISSION_DENIED`.
3. Non-admin overwriting an already `reserved` or `paid` ticket `/tickets/007` -> `PERMISSION_DENIED`.
4. Non-admin reserving `/tickets/007` without atomically creating a matching `/reservations/{id}` -> `PERMISSION_DENIED`.
5. Non-admin creating `/reservations/res_1` with `buyerUid` set to another user's UID -> `PERMISSION_DENIED`.
6. Non-admin creating `/reservations/res_1` with `status: "confirmed"` instead of `"pending"` -> `PERMISSION_DENIED`.
7. Shadow/Ghost field injection (`isAdmin: true`, `extraField: 1`) on `/reservations/res_1` or `/tickets/007` -> `PERMISSION_DENIED`.
8. Unbounded array attack (`ticketNumbers` with 50 items instead of max 10) -> `PERMISSION_DENIED`.
9. Path ID poisoning (`/tickets/invalid_999` or 1.5KB ID string) -> `PERMISSION_DENIED`.
10. Non-admin reading (`get` or `list`) another user's `/reservations/{id}` containing WhatsApp PII -> `PERMISSION_DENIED`.
11. Self-promotion by writing `/admins/{uid}` as a non-admin -> `PERMISSION_DENIED`.
12. Client-forged timestamp (`createdAt` != `request.time`) -> `PERMISSION_DENIED`.
