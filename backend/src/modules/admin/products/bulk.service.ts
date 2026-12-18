import { BadRequestException, Injectable } from '@nestjs/common';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { Actor, AuditService } from '../../../middlewares/admin/audit.service';
import { toCsv } from '../../../middlewares/admin/csv';

/** Columns of the bulk price and stock file, in order. */
export const BULK_COLUMNS = ['code', 'name', 'mrp_rs', 'price_rs', 'stock', 'status'] as const;
const MAX_ROWS = 5000;

interface RowError {
  row: number;
  code: string;
  message: string;
}

/** Parses CSV text (quoted cells, commas and new lines inside quotes, Excel BOM). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^﻿/, '');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Excel adds a leading ' to cells our export protects; drop it again. */
const clean = (value: string | undefined) => (value ?? '').trim().replace(/^'(?=[=+\-@])/, '');

const toPaise = (value: string) => {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null;
  return Math.round(Number(value) * 100);
};

/**
 * Catalog Bulk Import / Export (SRS Module 3, 3.2.3): download every product with its MRP,
 * price, stock and status, edit the file in Excel, and upload it back. Rows are checked first;
 * nothing is saved while any row has an error.
 */
@Injectable()
export class AdminCatalogBulkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async exportCsv(): Promise<string> {
    const products = await this.prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
      select: {
        slug: true,
        name: true,
        mrpPaise: true,
        pricePaise: true,
        stock: true,
        status: true,
      },
    });
    return toCsv(
      [...BULK_COLUMNS],
      products.map((p) => [
        p.slug,
        p.name,
        (p.mrpPaise / 100).toFixed(2),
        (p.pricePaise / 100).toFixed(2),
        p.stock,
        p.status,
      ]),
    );
  }

  async importCsv(content: Buffer | undefined, apply: boolean, actor: Actor) {
    if (!content?.length) throw new BadRequestException('Choose a CSV file');
    const rows = parseCsv(content.toString('utf8'));
    const header = (rows.shift() ?? []).map((h) => clean(h).toLowerCase());
    const missing = BULK_COLUMNS.filter((c) => c !== 'name' && !header.includes(c));
    if (missing.length)
      throw new BadRequestException(
        `The file needs these columns: ${missing.join(', ')}. Download the current file to start.`,
      );
    if (rows.length === 0) throw new BadRequestException('The file has no product rows');
    if (rows.length > MAX_ROWS)
      throw new BadRequestException(`Upload ${MAX_ROWS} rows or fewer at a time`);
    const col = (row: string[], name: (typeof BULK_COLUMNS)[number]) =>
      clean(row[header.indexOf(name)]);

    const codes = rows.map((row) => col(row, 'code').toLowerCase());
    const products = await this.prisma.product.findMany({
      where: { slug: { in: codes }, deletedAt: null },
      select: { id: true, slug: true, mrpPaise: true, pricePaise: true, stock: true, status: true },
    });
    const bySlug = new Map(products.map((p) => [p.slug, p]));

    const errors: RowError[] = [];
    const changes: Array<{
      id: string;
      code: string;
      before: { mrpPaise: number; pricePaise: number; stock: number; status: ProductStatus };
      after: { mrpPaise: number; pricePaise: number; stock: number; status: ProductStatus };
    }> = [];
    const seen = new Set<string>();
    rows.forEach((row, index) => {
      const line = index + 2;
      const code = col(row, 'code').toLowerCase();
      const fail = (message: string) => errors.push({ row: line, code, message });
      if (!code) return fail('Product code is empty');
      if (seen.has(code)) return fail('This product appears twice in the file');
      seen.add(code);
      const product = bySlug.get(code);
      if (!product) return fail('No product with this code');
      const mrp = toPaise(col(row, 'mrp_rs'));
      const price = toPaise(col(row, 'price_rs'));
      const stockText = col(row, 'stock');
      const stock = /^\d+$/.test(stockText) ? Number(stockText) : null;
      const statusText = col(row, 'status').toUpperCase() || product.status;
      if (mrp === null || mrp < 100) return fail('MRP must be a number of at least 1.00');
      if (price === null || price < 100) return fail('Price must be a number of at least 1.00');
      if (price > mrp) return fail('Price can’t be more than MRP');
      if (stock === null || stock > 1_000_000) return fail('Stock must be a whole number');
      let status = product.status;
      if (statusText !== product.status) {
        const switchable: ProductStatus[] = [ProductStatus.LIVE, ProductStatus.INACTIVE];
        if (
          !switchable.includes(statusText as ProductStatus) ||
          !switchable.includes(product.status)
        )
          return fail(`Status can only switch between LIVE and INACTIVE (now ${product.status})`);
        status = statusText as ProductStatus;
      }
      const before = {
        mrpPaise: product.mrpPaise,
        pricePaise: product.pricePaise,
        stock: product.stock,
        status: product.status,
      };
      const after = { mrpPaise: mrp, pricePaise: price, stock, status };
      if (JSON.stringify(before) !== JSON.stringify(after))
        changes.push({ id: product.id, code, before, after });
    });

    const summary = {
      rows: rows.length,
      changes: changes.length,
      unchanged: rows.length - changes.length - errors.length,
      errors: errors.slice(0, 200),
      errorCount: errors.length,
      preview: changes
        .slice(0, 50)
        .map((c) => ({ code: c.code, before: c.before, after: c.after })),
      applied: false,
    };
    if (!apply || errors.length || changes.length === 0) return summary;

    await this.prisma.$transaction(async (tx) => {
      for (const change of changes) {
        await tx.product.update({ where: { id: change.id }, data: change.after });
      }
      await this.audit.log(
        actor,
        {
          action: 'product.bulk_update',
          entity: 'product',
          summary: `Bulk price and stock upload: ${changes.length} products`,
          before: changes.slice(0, 100).map((c) => ({ code: c.code, ...c.before })),
          after: changes.slice(0, 100).map((c) => ({ code: c.code, ...c.after })),
        },
        tx,
      );
    });
    return { ...summary, applied: true };
  }
}
