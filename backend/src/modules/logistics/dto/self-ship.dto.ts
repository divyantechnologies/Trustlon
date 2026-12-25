import { SelfShipMethod } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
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
  ValidateIf,
} from 'class-validator';
import { SEARCH_FIELDS, type SearchField } from '../helpers/product-search';

const empty = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const SELF_SHIP_TABS = [
  'all',
  'to_accept',
  'to_pack',
  'to_ship',
  'in_transit',
  'delivered',
  'returns',
  'cancelled',
  'problems',
] as const;
export type SelfShipTab = (typeof SELF_SHIP_TABS)[number];

export class SelfShipQuery {
  @IsOptional()
  @Transform(empty)
  @IsIn(SELF_SHIP_TABS)
  tab?: SelfShipTab;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  /** How q matches products: title, ID, brand, SKU or TUIN. Order number and AWB always match. */
  @IsOptional()
  @Transform(empty)
  @IsIn(SEARCH_FIELDS)
  by?: SearchField;

  @IsOptional()
  @Transform(empty)
  @IsUUID()
  vendorId?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(['COD', 'PREPAID'])
  payment?: 'COD' | 'PREPAID';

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
  pageSize = 25;
}

export const SELLER_CANCEL_REASONS = {
  OUT_OF_STOCK: 'Out of stock',
  PRICE_ERROR: 'Wrong price on the listing',
  CANNOT_SHIP: 'Cannot ship to this address',
  DAMAGED: 'Item damaged or failed quality check',
  BUYER_ASKED: 'Customer asked to cancel',
  OTHER: 'Other reason',
} as const;

export class SelfShipCancelDto {
  @IsIn(Object.keys(SELLER_CANCEL_REASONS))
  reason!: keyof typeof SELLER_CANCEL_REASONS;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class SelfShipPackDto {
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(70_000)
  weightGrams!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(300)
  lengthCm!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(300)
  widthCm!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(300)
  heightCm!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  boxes?: number;
}

export class SelfShipShipDto {
  @IsIn(Object.values(SelfShipMethod))
  method!: SelfShipMethod;

  /** Trustlon partner courier to book (Trustlon courier). */
  @ValidateIf((o: SelfShipShipDto) => o.method === SelfShipMethod.TRUSTLON_COURIER)
  @IsUUID()
  courierId?: string;

  /** The seller's own courier (own courier). */
  @ValidateIf((o: SelfShipShipDto) => o.method === SelfShipMethod.OWN_COURIER)
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  courierName?: string;

  @ValidateIf((o: SelfShipShipDto) => o.method === SelfShipMethod.OWN_COURIER)
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value))
  @Matches(/^[A-Z0-9-]{6,30}$/, { message: 'Tracking number (AWB) is 6 to 30 letters or numbers' })
  awb?: string;

  @IsOptional()
  @Transform(trim)
  @Matches(/^https:\/\/[^\s]{4,290}$/, { message: 'Tracking link must start with https://' })
  trackingUrl?: string;
}

export const TRACKING_STATUSES = [
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED_ATTEMPT',
  'RTO_INITIATED',
  'RTO_DELIVERED',
  'LOST',
] as const;
export type TrackingStatus = (typeof TRACKING_STATUSES)[number];

export class SelfShipTrackDto {
  @IsIn(TRACKING_STATUSES)
  status!: TrackingStatus;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  location?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  note?: string;

  /** Who took the parcel (delivered). */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  receivedBy?: string;
}

export class SellerSelfShipSettingsDto {
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(240)
  pickupAddress!: string;

  @Matches(/^[1-9]\d{5}$/, { message: 'Enter a 6-digit PIN code' })
  pickupPincode!: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  pickupContactName!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @Matches(/^(\+91)?[6-9]\d{9}$/, { message: 'Enter a 10-digit mobile number' })
  pickupPhone!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  handlingDays!: number;

  @IsIn(Object.values(SelfShipMethod))
  selfShipMethod!: SelfShipMethod;

  @IsBoolean()
  selfShipCod!: boolean;

  /** Orders after this time (India) count from the next day. Empty: no cut-off. */
  @IsOptional()
  @Transform(empty)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Use HH:mm, e.g. 14:00' })
  deliveryCutoffTime?: string;
}

export class AdminSelfShipSellerDto {
  @IsBoolean()
  selfShip!: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  handlingDays!: number;

  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(72)
  acceptWithinHours!: number;
}

export class SelfShipRemitDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  ids!: string[];

  @Transform(trim)
  @IsString()
  @MinLength(4)
  @MaxLength(60)
  reference!: string;
}

export class SellerProductsQuery {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(SEARCH_FIELDS)
  by?: SearchField;

  @IsOptional()
  @Transform(empty)
  @IsUUID()
  vendorId?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(['out', 'low', 'no_sku'])
  filter?: 'out' | 'low' | 'no_sku';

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
  pageSize = 25;
}

export class SellerProductDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  @Matches(/^$|^[A-Za-z0-9][A-Za-z0-9._\/-]*$/, { message: 'SKU can use letters, numbers, dot, dash, underscore and slash' })
  sku?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stock?: number;
}

export class SellerScopeQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  vendorId?: string;
}
