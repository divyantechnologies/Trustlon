import { BinKind, InboundSource, InboundStatus, PickStatus, StockLotStatus } from '@prisma/client';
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

const empty = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class WarehouseScope {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;
}

/* Warehouses and bins */

export class CreateWarehouseDto {
  @Transform(upper)
  @Matches(/^[A-Z0-9-]{2,12}$/, { message: 'Use 2 to 12 letters, digits or dashes, e.g. WH-JPR' })
  code!: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  /** The brand organization this warehouse belongs to. */
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  organizationId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @Transform(empty)
  @Matches(/^\d{6}$/, { message: 'PIN codes have 6 digits' })
  pincode?: string;
}

/** Makes bins zone-rack-level, e.g. A-01-1 … A-04-3. */
export class GenerateBinsDto {
  @Transform(upper)
  @Matches(/^[A-Z0-9]{1,4}$/, { message: 'Use 1 to 4 letters or digits, e.g. A' })
  zone!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  racks!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  levels!: number;

  @IsEnum(BinKind)
  kind!: BinKind;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  capacity?: number;
}

/* Inbound */

export class InboundQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsEnum(InboundStatus)
  status?: InboundStatus;
}

export class InboundLineDto {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  productId?: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  productName!: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(60)
  batch?: string;

  @IsOptional()
  @Transform(empty)
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  expiryOn?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  expectedQty!: number;
}

export class CreateInboundDto {
  @IsUUID()
  warehouseId!: string;

  @IsEnum(InboundSource)
  source!: InboundSource;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  supplierName!: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(60)
  reference?: string;

  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  expectedOn!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InboundLineDto)
  lines!: InboundLineDto[];
}

export class ReceiveLineDto {
  @IsUUID()
  lineId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  receivedQty!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  damagedQty = 0;

  /** PASSED goes to stock, HELD waits in quality hold, REJECTED is not stocked. */
  @IsIn(['PASSED', 'HELD', 'REJECTED'])
  qcStatus!: 'PASSED' | 'HELD' | 'REJECTED';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  qcNote?: string;
}

export class ReceiveDto {
  /** Bin the goods land in; the warehouse's first receiving bin when left out. */
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  binId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiveLineDto)
  lines!: ReceiveLineDto[];
}

export class PutawayMoveDto {
  @IsUUID()
  lotId!: string;

  @IsUUID()
  binId!: string;
}

export class PutawayDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PutawayMoveDto)
  moves!: PutawayMoveDto[];
}

/* Inventory */

export class LotQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsEnum(StockLotStatus)
  status?: StockLotStatus;

  /** Lots expiring within this many days (FEFO view). */
  @IsOptional()
  @Transform(empty)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(730)
  expiringDays?: number;

  @IsOptional()
  @Transform(empty)
  @IsUUID()
  binId?: string;
}

export class HoldDto {
  @IsEnum(StockLotStatus)
  status!: StockLotStatus;

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add a short reason' })
  @MaxLength(300)
  reason!: string;
}

export class MoveLotDto {
  @IsUUID()
  binId!: string;

  /** Units to move; the whole lot when left out. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity?: number;
}

export class CountLineDto {
  @IsUUID()
  lotId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  counted!: number;
}

export class CycleCountDto {
  @IsUUID()
  binId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CountLineDto)
  lines!: CountLineDto[];
}

export class AdjustmentQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(['PENDING_APPROVAL', 'APPROVED', 'REJECTED'])
  status?: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
}

export class CreateAdjustmentDto {
  @IsUUID()
  lotId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(-1_000_000)
  @Max(1_000_000)
  delta!: number;

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Say why the stock is different' })
  @MaxLength(300)
  reason!: string;
}

/* Outbound */

export class PickQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsEnum(PickStatus)
  status?: PickStatus;
}

export class PickSourceDto {
  @IsIn(['ORDER', 'PO', 'MCF'])
  type!: 'ORDER' | 'PO' | 'MCF';

  @IsUUID()
  id!: string;
}

export class CreatePickListsDto {
  @IsUUID()
  warehouseId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PickSourceDto)
  sources!: PickSourceDto[];
}

export class ScanDto {
  /** A lot label (LOT-…) or a unit's printed code. */
  @Transform(upper)
  @IsString()
  @MinLength(4)
  @MaxLength(64)
  code!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  quantity?: number;
}

export class ConfirmPickDto {
  /** Needed when some units could not be found. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  shortReason?: string;
}

export class PackageDto {
  @IsIn(['CASE', 'PALLET'])
  kind!: 'CASE' | 'PALLET';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  units!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_000_000)
  weightGrams?: number;
}

export class PackDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PackageDto)
  packages!: PackageDto[];
}

/** Books the shipment: a courier with its AWB, or Trustlon riders for local delivery. */
export class DispatchDto {
  @IsIn(['COURIER', 'HYPERLOCAL'])
  mode: 'COURIER' | 'HYPERLOCAL' = 'COURIER';

  @ValidateIf((dto: DispatchDto) => dto.mode === 'COURIER')
  @IsUUID()
  courierId?: string;

  @ValidateIf((dto: DispatchDto) => dto.mode === 'COURIER')
  @Transform(upper)
  @Matches(/^[A-Z0-9-]{6,40}$/, { message: 'Use the AWB as printed' })
  awb?: string;

  @IsOptional()
  @Transform(empty)
  @Matches(/^\d{12}$/, { message: 'An e-way bill number has 12 digits' })
  ewayBill?: string;
}

export class CancelPickDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;

  @IsOptional()
  @IsBoolean()
  confirm?: boolean;
}
