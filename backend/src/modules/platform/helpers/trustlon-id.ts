import { OrgType, Prisma, PrismaClient } from '@prisma/client';

/** TLB… brand, TLP… partner, TLA… the platform itself. */
export const TRUSTLON_ID_PATTERN = /^TL[ABP]\d{6,9}$/;

export const TRUSTLON_ID_PREFIX: Record<OrgType, string> = {
  [OrgType.BRAND]: 'TLB',
  [OrgType.PARTNER]: 'TLP',
  [OrgType.PLATFORM]: 'TLA',
};

/** "tlb 100 004" → "TLB100004", or null when it isn't a Trustlon ID. */
export function normaliseTrustlonId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const value = input.replace(/[\s-]/g, '').toUpperCase();
  return TRUSTLON_ID_PATTERN.test(value) ? value : null;
}

/** The next Trustlon ID for a new organization. */
export async function nextTrustlonId(
  db: PrismaClient | Prisma.TransactionClient,
  orgType: OrgType,
): Promise<string> {
  const [row] = await db.$queryRaw<Array<{ n: bigint }>>`
    SELECT nextval('organization_trustlon_id_seq') AS n`;
  return `${TRUSTLON_ID_PREFIX[orgType]}${row.n.toString()}`;
}
