import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import { AdminListQuery } from '../../../middlewares/admin/admin-query';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const SETTLEMENT_STATUSES = [
  'AWAITING_DELIVERY',
  'IN_ESCROW',
  'ELIGIBLE',
  'REFUNDED',
] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

export class LedgerQuery extends AdminListQuery {
  @IsOptional()
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @IsOptional()
  @IsIn(['COD', 'ONLINE'])
  payment?: 'COD' | 'ONLINE';

  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsIn(SETTLEMENT_STATUSES)
  status?: SettlementStatus;
}

export class GstReportQuery {
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Use YYYY-MM' })
  month?: string;

  @IsOptional()
  @IsIn(['json', 'csv'])
  format?: 'json' | 'csv';
}
