/**
 * Verification specification for the "Dirty Dozen" security payloads against firestore.rules.
 * Executed conceptually/via Firebase Rules Unit Testing when emulator is active.
 */
export const DIRTY_DOZEN_CASES = [
  {
    name: '1. Spoofed admin email with email_verified=false writing /raffle/main',
    operation: 'update /raffle/main',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Non-admin marking /tickets/007 directly as status=paid',
    operation: 'update /tickets/007',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Non-admin hijacking an already reserved/paid /tickets/007',
    operation: 'update /tickets/007 (existing status != available)',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Non-admin reserving /tickets/007 without atomic /reservations/{id}',
    operation: 'update /tickets/007 (missing existsAfter reservation)',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Non-admin creating /reservations/res_1 with mismatched buyerUid',
    operation: 'create /reservations/res_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Non-admin creating /reservations/res_1 with status=confirmed',
    operation: 'create /reservations/res_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Ghost/shadow field injection (isVerified: true) on write',
    operation: 'create /reservations/res_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Unbounded ticketNumbers array (> 10 tickets)',
    operation: 'create /reservations/res_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Invalid ticketId (/tickets/999 or oversized ID)',
    operation: 'create /tickets/999',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Non-admin reading another buyer reservation PII',
    operation: 'get/list /reservations/other_res',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Non-admin writing to /admins/{uid}',
    operation: 'create /admins/attacker',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Client-forged timestamp (createdAt != request.time)',
    operation: 'create /reservations/res_1',
    expected: 'PERMISSION_DENIED',
  },
] as const;
