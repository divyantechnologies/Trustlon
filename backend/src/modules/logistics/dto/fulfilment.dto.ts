import { BadgeStatus, CodStatus, FulfilmentChannel, FulfilmentSpeed, FulfilmentStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { AdminListQuery } from '../../../common/dto/admin-list.query';
import { BADGE_KEYS } from '../services/fulfilment-engine.service';
import { SEARCH_FIELDS, type SearchField } from '../helpers/product-search';

const empty = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/* Inventory by product */

export class StockProductsQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(['out', 'low', 'hold', 'expiring', 'unsynced'])
  filter?: 'out' | 'low' | 'hold' | 'expiring' | 'unsynced';

  /** Which product field q is matched against. */
  @IsOptional()
  @Transform(empty)
  @IsIn(SEARCH_FIELDS)
  by?: SearchField;
}

/** Product lookup by title, ID, brand, SKU or TUIN. */
export class ProductSearchQuery {
  @IsOptional()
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
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(25)
  limit?: number;
}

export class ProductCodesDto {
  /** Seller's stock-keeping code; empty clears it. */
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  @Matches(/^$|^[A-Za-z0-9][A-Za-z0-9._\/-]*$/, { message: 'SKU can use letters, numbers, dot, dash, underscore and slash' })
  sku!: string;
}

export class SkuSettingsDto {
  @IsBoolean()
  syncEnabled!: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  safetyStock!: number;
}

export class BadgeQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsIn(BADGE_KEYS)
  badge?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(SEARCH_FIELDS)
  by?: SearchField;

  @IsOptional()
  @Transform(empty)
  @IsEnum(BadgeStatus)
  status?: BadgeStatus;
}

export class BadgeLookupQuery {
  /** Comma-separated product ids. */
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').map((v) => v.trim()).filter(Boolean) : value))
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  productIds!: string[];
}

/* Fulfilled by Trustlon (multi-channel) orders */

export class FulfilmentQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @Transform(empty)
  @IsEnum(FulfilmentStatus)
  status?: FulfilmentStatus;

  @IsOptional()
  @Transform(empty)
  @IsEnum(FulfilmentChannel)
  channel?: FulfilmentChannel;

  @IsOptional()
  @Transform(empty)
  @IsIn(['PREPAID', 'COD'])
  paymentMode?: 'PREPAID' | 'COD';
}

export class FulfilmentLineDto {
  @IsUUID()
  productId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  quantity!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  unitPricePaise?: number;
}

export class CreateFulfilmentDto {
  @IsUUID()
  organizationId!: string;

  @IsEnum(FulfilmentChannel)
  channel!: FulfilmentChannel;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  channelOrderRef!: string;

  @IsEnum(FulfilmentSpeed)
  speed: FulfilmentSpeed = FulfilmentSpeed.STANDARD;

  @IsIn(['PREPAID', 'COD'])
  paymentMode!: 'PREPAID' | 'COD';

  /** Cash to collect; defaults to the order value for COD. */
  @ValidateIf((dto: CreateFulfilmentDto) => dto.paymentMode === 'COD' && dto.codPaise !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  codPaise?: number;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  shipToName!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @Matches(/^\+?\d{10,15}$/, { message: 'Use a 10-digit mobile number' })
  shipToPhone!: string;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  shipToLine1!: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(200)
  shipToLine2?: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  shipToCity!: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  shipToState!: string;

  @Matches(/^[1-9]\d{5}$/, { message: 'Use a 6-digit PIN code' })
  shipToPincode!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => FulfilmentLineDto)
  lines!: FulfilmentLineDto[];
}

/**
 * CSV: channel_order_ref, channel, payment (PREPAID/COD), speed, name, phone, address, city, state,
 * pincode, product_id, quantity, unit_price (₹). One row per product; rows with the same reference
 * make one order.
 */
export class ImportFulfilmentDto {
  @IsUUID()
  organizationId!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(500_000)
  csv!: string;
}

export class FulfilmentReasonDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

/* Cash on delivery */

export class CodQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsEnum(CodStatus)
  status?: CodStatus;

  @IsOptional()
  @Transform(empty)
  @IsUUID()
  courierId?: string;
}

export class RemitDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  shipmentIds!: string[];

  @Transform(trim)
  @Matches(/^[A-Za-z0-9-/]{4,60}$/, { message: 'Use the UTR or remittance number as given' })
  reference!: string;
}
