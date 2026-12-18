import { UserRole } from '@prisma/client';
import { Actor } from '../../../middlewares/admin/audit.service';

/** Who scheduled finance jobs act as in the audit log and on approval requests. */
export const SYSTEM_ACTOR: Actor = {
  id: '00000000-0000-0000-0000-000000000000',
  role: UserRole.SUPER_ADMIN,
};
export const SYSTEM_NAME = 'Trustlon automation';

/** Emitted when a payout run is approved, so its transfers can be sent. */
export const PAYOUT_RUN_APPROVED = 'payout-run.approved';
