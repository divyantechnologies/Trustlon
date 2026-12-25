import {
  PlatformInvoiceStatus,
  PurchaseOrderStatus,
  RecallSeverity,
  RecallStatus,
  ScanAlertReason,
  ScanAlertStatus,
  TicketCategory,
  TicketChannel,
  TicketStatus,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AdminListQuery } from '../../../common/dto/admin-list.query';
import { DateRangeQuery } from '../../../common/dto/admin-shared.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const empty = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

class Reason {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add a short reason' })
  @MaxLength(300)
  reason!: string;
}

/* B2B purchase orders */

export class PurchaseOrderQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(PurchaseOrderStatus)
  status?: PurchaseOrderStatus;

  @IsOptional()
  @Transform(empty)
  @IsUUID()
  organizationId?: string;
}

export class CancelPurchaseOrderDto extends Reason {}

/* Scans, alerts and recalls */

export class ScanMapQuery extends DateRangeQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  organizationId?: string;
}

export class ScanAlertQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(ScanAlertStatus)
  status?: ScanAlertStatus;

  @IsOptional()
  @Transform(empty)
  @IsEnum(ScanAlertReason)
  reason?: ScanAlertReason;
}

export class ScanAlertUpdateDto {
  @IsEnum(ScanAlertStatus)
  status!: ScanAlertStatus;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RecallQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(RecallStatus)
  status?: RecallStatus;
}

export class CreateRecallDto {
  @IsUUID()
  organizationId!: string;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  batch?: string;

  @Transform(trim)
  @IsString()
  @MinLength(4)
  @MaxLength(160)
  title!: string;

  @Transform(trim)
  @IsString()
  @MinLength(10, { message: 'Explain the reason in a sentence or two' })
  @MaxLength(1000)
  reason!: string;

  @IsEnum(RecallSeverity)
  severity!: RecallSeverity;

  @IsBoolean()
  stopSales!: boolean;
}

export class CloseRecallDto {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add a short note' })
  @MaxLength(500)
  note!: string;
}

/* Gateway reconciliation */

export const RECON_VIEWS = ['all', 'matched', 'mismatch', 'not_settled', 'unknown'] as const;
export type ReconView = (typeof RECON_VIEWS)[number];

export class ReconciliationQuery extends DateRangeQuery {
  @IsOptional()
  @IsIn(RECON_VIEWS)
  view: ReconView = 'all';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 50;

  @IsOptional()
  @IsIn(['json', 'csv'])
  format?: 'json' | 'csv';
}

export class SettlementRowDto {
  @Transform(trim)
  @Matches(/^[A-Za-z0-9_]{6,60}$/, { message: 'Payment IDs look like pay_XXXXXXXX' })
  paymentId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  amountPaise!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  feePaise!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  taxPaise!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  utr?: string;

  @IsOptional()
  @Transform(empty)
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  settledOn?: string;
}

export class ImportSettlementsDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  batchName?: string;

  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => SettlementRowDto)
  rows!: SettlementRowDto[];
}

/* Platform invoices */

export class InvoiceQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @Matches(PERIOD, { message: 'Use YYYY-MM' })
  period?: string;

  @IsOptional()
  @Transform(empty)
  @IsEnum(PlatformInvoiceStatus)
  status?: PlatformInvoiceStatus;
}

export class GenerateInvoicesDto {
  @Matches(PERIOD, { message: 'Use YYYY-MM' })
  period!: string;
}

export class InvoicePaidDto {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add the payment reference (UTR)' })
  @MaxLength(80)
  reference!: string;
}

export class VoidInvoiceDto extends Reason {}

/* Support tickets */

export class TicketQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @IsOptional()
  @Transform(empty)
  @IsEnum(TicketCategory)
  category?: TicketCategory;

  /** "open" = open, in progress or waiting for the customer. */
  @IsOptional()
  @IsIn(['open'])
  state?: 'open';

  @IsOptional()
  @Transform(empty)
  @IsEnum(TicketChannel)
  channel?: TicketChannel;

  /** "me" = assigned to the signed-in agent, "none" = nobody yet. */
  @IsOptional()
  @Transform(empty)
  @IsIn(['me', 'none'])
  assignee?: 'me' | 'none';

  @IsOptional()
  @Transform(empty)
  @IsIn(['escalated'])
  flag?: 'escalated';
}

export class TicketAssignDto {
  /** Staff user to assign; empty unassigns. */
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  assigneeId?: string;
}

export class TicketEscalateDto {
  @IsIn(['BRAND', 'PLATFORM'])
  to!: 'BRAND' | 'PLATFORM';

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Say why it is being escalated' })
  @MaxLength(500)
  note!: string;
}

/** A request that came in on WhatsApp, email or phone, logged by an agent. */
export class CreateTicketDto {
  /** Customer's mobile number or email. */
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(120)
  customer!: string;

  @IsIn([TicketChannel.WHATSAPP, TicketChannel.EMAIL, TicketChannel.PHONE])
  channel!: TicketChannel;

  @IsEnum(TicketCategory)
  category!: TicketCategory;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  subject!: string;

  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(4000)
  message!: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(20)
  orderNumber?: string;
}

export class TicketReplyDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(4000)
  message!: string;

  /** Status after the reply; waiting for the customer by default. */
  @IsOptional()
  @IsIn([TicketStatus.IN_PROGRESS, TicketStatus.AWAITING_CUSTOMER, TicketStatus.RESOLVED])
  status?: TicketStatus;
}

export class TicketStatusDto {
  @IsEnum(TicketStatus)
  status!: TicketStatus;
}
