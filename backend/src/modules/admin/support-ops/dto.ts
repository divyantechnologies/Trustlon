import {
  CallStatus,
  CounterfeitDecision,
  CounterfeitSource,
  CounterfeitStatus,
  ChargebackStatus,
  CodRemittanceMethod,
  ReassignmentKind,
  SubOrderStatus,
  TicketCategory,
  WriteOffStatus,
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
import { AdminListQuery } from '../../../middlewares/admin/admin-query';

const empty = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

class Reason {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add a short reason' })
  @MaxLength(300)
  reason!: string;
}

/** Order statuses still moving, shown on Live orders. */
export const LIVE_STATUSES = [
  SubOrderStatus.PLACED,
  SubOrderStatus.CONFIRMED,
  SubOrderStatus.PACKED,
  SubOrderStatus.SHIPPED,
  SubOrderStatus.OUT_FOR_DELIVERY,
] as const;

export class LiveOrdersQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsIn(LIVE_STATUSES)
  status?: (typeof LIVE_STATUSES)[number];

  /** Only orders past or close to their deadline. */
  @IsOptional()
  @Transform(empty)
  @IsIn(['breached', 'due_soon'])
  sla?: 'breached' | 'due_soon';
}

/* Order reassignment */

export class ReassignmentQueueQuery extends AdminListQuery {
  /** "missed" = not accepted within the SLA. */
  @IsOptional()
  @IsIn(['missed', 'all'])
  view: 'missed' | 'all' = 'missed';
}

export class ReassignDto extends Reason {
  @IsUUID()
  vendorId!: string;
}

export class ReassignmentHistoryQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(ReassignmentKind)
  kind?: ReassignmentKind;
}

/* Support tools */

export class CannedReplyDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  title!: string;

  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  body!: string;

  @IsOptional()
  @Transform(empty)
  @IsEnum(TicketCategory)
  category?: TicketCategory;
}

export class LookupQuery {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Type at least 3 characters' })
  @MaxLength(120)
  q!: string;
}

/* Settlements and payouts */

export class PayoutPreviewQuery {
  /** Include sub-orders eligible on or before this date. */
  @IsOptional()
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  cutoff?: string;
}

export class CreatePayoutRunDto {
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  cutoff!: string;

  /** Only these partners; empty means everyone eligible. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  vendorIds?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class PayoutRunQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsIn(['PENDING_APPROVAL', 'APPROVED', 'PAID', 'CANCELLED'])
  status?: string;
}

export class PayoutLinePaidDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9]{8,30}$/, { message: 'Enter the bank UTR (8 to 30 letters and digits)' })
  utr!: string;
}

export class CancelPayoutRunDto extends Reason {}

/* Journals and chargebacks */

export class JournalQuery extends AdminListQuery {
  @IsOptional()
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(['SALE', 'PAYOUT', 'CHARGEBACK', 'COD'])
  type?: 'SALE' | 'PAYOUT' | 'CHARGEBACK' | 'COD';
}

export class ChargebackQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(ChargebackStatus)
  status?: ChargebackStatus;
}

export class CreateChargebackDto {
  /** Gateway payment ID or order number. */
  @Transform(trim)
  @IsString()
  @MinLength(4)
  @MaxLength(60)
  reference!: string;

  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(100_000_000)
  amountPaise!: number;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;

  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  respondBy!: string;
}

export class UpdateChargebackDto {
  @IsEnum(ChargebackStatus)
  status!: ChargebackStatus;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  evidence?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  outcomeNote?: string;
}

/* Call-masking log */

export class CallQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(CallStatus)
  status?: CallStatus;
}

export class LogCallDto {
  /** Ticket number (TK…) or order number the call is about. */
  @Transform(trim)
  @IsString()
  @MinLength(4)
  @MaxLength(24)
  reference!: string;

  @IsIn(['CUSTOMER', 'PARTNER'])
  party!: 'CUSTOMER' | 'PARTNER';

  @IsEnum(CallStatus)
  status!: CallStatus;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(4 * 3600)
  durationSec = 0;

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Write what was agreed on the call' })
  @MaxLength(500)
  outcome!: string;
}

/* CSAT */

export class CsatQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsIn(['answered', 'waiting', 'unhappy'])
  view?: 'answered' | 'waiting' | 'unhappy';
}

export class CsatAnswerDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  comment?: string;
}

/* COD remittance */

export class CodOutstandingQuery {
  @IsOptional()
  @Transform(empty)
  @IsIn(['all', 'outstanding', 'overdue'])
  view?: 'all' | 'outstanding' | 'overdue';
}

export class CodRemittanceQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  vendorId?: string;
}

export class RecordCodRemittanceDto {
  @IsUUID()
  vendorId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(1_000_000_000)
  amountPaise!: number;

  @IsIn([CodRemittanceMethod.BANK_TRANSFER, CodRemittanceMethod.UPI, CodRemittanceMethod.CASH_DEPOSIT])
  method!: CodRemittanceMethod;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @Matches(/^[A-Za-z0-9]{6,40}$/, { message: 'Use the bank reference (letters and digits)' })
  utr?: string;

  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  receivedOn!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  note?: string;
}

/* Bank statement */

export class BankLineDto {
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  txnOn!: string;

  @Transform(trim)
  @IsString()
  @MaxLength(300)
  narration!: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(60)
  reference?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  creditPaise = 0;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  debitPaise = 0;
}

export class ImportBankStatementDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  statementName?: string;

  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => BankLineDto)
  lines!: BankLineDto[];
}

export class BankLineQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsIn(['matched', 'unmatched'])
  view?: 'matched' | 'unmatched';

  @IsOptional()
  @Transform(empty)
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Transform(empty)
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  to?: string;
}

export class MatchBankLineDto {
  /** Empty clears the match. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  note?: string;

  @IsIn(['MANUAL', 'CLEAR'])
  action!: 'MANUAL' | 'CLEAR';
}

/* Write-offs */

export class WriteOffQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(WriteOffStatus)
  status?: WriteOffStatus;
}

export class CreateWriteOffDto {
  @IsIn(['COD_BALANCE', 'BANK_LINE'])
  kind!: 'COD_BALANCE' | 'BANK_LINE';

  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @IsOptional()
  @IsUUID()
  bankLineId?: string;

  /** For a COD balance; the whole balance when left out. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(100)
  amountPaise?: number;

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Explain why this can’t be recovered' })
  @MaxLength(300)
  reason!: string;
}

/* Counterfeit intake */

export class CounterfeitQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(CounterfeitStatus)
  status?: CounterfeitStatus;

  @IsOptional()
  @Transform(empty)
  @IsEnum(CounterfeitSource)
  source?: CounterfeitSource;
}

export class CounterfeitNoteDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  body!: string;
}

export class CounterfeitRouteDto {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Tell the brand what to check' })
  @MaxLength(500)
  note!: string;
}

export class CounterfeitDecideDto {
  @IsEnum(CounterfeitDecision)
  decision!: CounterfeitDecision;

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Write the reason for the decision' })
  @MaxLength(1000)
  note!: string;

  /** For a confirmed fake: take the listing off the store. */
  @IsOptional()
  delistProduct?: boolean;

  /** For a confirmed fake: hold the partner's payouts. */
  @IsOptional()
  holdPayouts?: boolean;
}

export class CreateCounterfeitCaseDto {
  @Transform(trim)
  @IsString()
  @MinLength(10, { message: 'Describe what looks fake' })
  @MaxLength(1000)
  description!: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() || undefined : value))
  @IsString()
  @MaxLength(64)
  code?: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(20)
  orderNumber?: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(200)
  purchasedFrom?: string;
}

/** Verify page report; name and contact are needed only when not signed in. */
export class PublicCounterfeitReportDto extends CreateCounterfeitCaseDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  contact?: string;
}

/* Finance automation */

export class UpdateAutomationDto {
  @IsOptional()
  @IsBoolean()
  settlementSync?: boolean;

  @IsOptional()
  @IsBoolean()
  bankSync?: boolean;

  @IsOptional()
  @IsBoolean()
  codIdMatch?: boolean;

  @IsOptional()
  @IsBoolean()
  autoPayoutRun?: boolean;

  /** ISO weekday, 1 = Monday. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(7)
  payoutWeekday?: number;

  @IsOptional()
  @IsBoolean()
  autoSendPayouts?: boolean;
}
