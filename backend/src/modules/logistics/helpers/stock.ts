import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor } from '../../../common/admin/audit.service';

export type Db = PrismaService | Prisma.TransactionClient;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A short code with no look-alike letters, e.g. "LOT-7F3K2Q". */
export function shortCode(prefix: string, length = 6): string {
  const bytes = randomBytes(length);
  let out = '';
  for (const b of bytes) out += ALPHABET.charAt(b % ALPHABET.length);
  return `${prefix}-${out}`;
}

/** A dated number, e.g. GRN-261217-4KQ2. */
export function docNumber(prefix: string): string {
  const d = new Date(Date.now() + 330 * 60_000).toISOString().slice(2, 10).replace(/-/g, '');
  return `${prefix}-${d}-${shortCode('', 4).slice(1)}`;
}

export async function staffName(db: Db, actor: Actor): Promise<string | null> {
  return (
    (await db.user.findUnique({ where: { id: actor.id }, select: { fullName: true } }))
      ?.fullName ?? null
  );
}

/** Writes one line of the stock ledger. */
export function movement(
  db: Db,
  data: {
    warehouseId: string;
    lotId?: string | null;
    kind: 'RECEIVE' | 'PUTAWAY' | 'PICK' | 'ADJUST' | 'HOLD' | 'RELEASE' | 'DISPATCH' | 'RETURN' | 'MOVE';
    quantity: number;
    fromBin?: string | null;
    toBin?: string | null;
    reference?: string | null;
    note?: string | null;
    actor: Actor;
    actorName: string | null;
  },
) {
  const { actor, ...rest } = data;
  return db.stockMovement.create({
    data: {
      ...rest,
      note: rest.note?.slice(0, 300) ?? null,
      actorId: actor.id,
    },
  });
}

export async function warehouseOrThrow(db: Db, id: string) {
  const w = await db.warehouse.findUnique({ where: { id } });
  if (!w) throw new NotFoundException('Warehouse not found');
  return w;
}

/** GS1 mod-10 check digit for the 17 digits before it. */
export function gs1CheckDigit(digits17: string): string {
  let sum = 0;
  for (let i = 0; i < digits17.length; i++) {
    const n = Number(digits17.charAt(digits17.length - 1 - i));
    sum += n * (i % 2 === 0 ? 3 : 1);
  }
  return String((10 - (sum % 10)) % 10);
}
