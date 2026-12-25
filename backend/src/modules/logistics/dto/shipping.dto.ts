import { CourierKind, RateZone, ShipmentStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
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
const bool = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/* Courier partners */

export class CourierDto {
  @Transform(upper)
  @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'Use 2 to 20 capitals, digits or _' })
  code!: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name!: string;

  @IsEnum(CourierKind)
  kind: CourierKind = CourierKind.COURIER;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @Matches(/^https:\/\/\S+\{awb\}\S*$/, { message: 'Use an https link with {awb} in it' })
  @MaxLength(300)
  trackingUrl?: string;

  @IsBoolean()
  supportsCod = true;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  priority = 1;

  @IsBoolean()
  active = true;
}

export class RateDto {
  @IsEnum(RateZone)
  zone!: RateZone;

  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(50_000)
  baseWeightGrams!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  basePaise!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  extraPerSlabPaise!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  codFlatPaise!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000)
  codPercentBps!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(200)
  rtoPercent!: number;
}

export class RatesDto {
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => RateDto)
  rates!: RateDto[];
}

/** Serviceability file as CSV text: pincode,prepaid,cod,pickup,tat_days (header optional). */
export class PincodesUploadDto {
  @IsString()
  @MinLength(6)
  @MaxLength(800_000)
  csv!: string;

  /** Replace the whole list instead of adding to it. */
  @IsBoolean()
  replace = false;
}

export class PincodeQuery extends AdminListQuery {}

export class QuoteQuery {
  @IsUUID()
  warehouseId!: string;

  @Matches(/^[1-9]\d{5}$/, { message: 'Use a 6-digit PIN code' })
  pincode!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_000_000)
  weightGrams = 500;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  codPaise?: number;
}

/* Shipments */

export const SHIPMENT_QUEUES = ['active', 'in_transit', 'failed', 'rto', 'eway', 'delivered', 'all'] as const;

export class ShipmentQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(SHIPMENT_QUEUES)
  queue?: (typeof SHIPMENT_QUEUES)[number];

  @IsOptional()
  @Transform(empty)
  @IsEnum(ShipmentStatus)
  status?: ShipmentStatus;

  @IsOptional()
  @Transform(empty)
  @IsIn(['COURIER', 'HYPERLOCAL'])
  mode?: 'COURIER' | 'HYPERLOCAL';

  @IsOptional()
  @Transform(empty)
  @IsIn(['FORWARD', 'REVERSE'])
  direction?: 'FORWARD' | 'REVERSE';

  @IsOptional()
  @Transform(empty)
  @IsUUID()
  courierId?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(['PREPAID', 'COD'])
  paymentMode?: 'PREPAID' | 'COD';
}

/** A tracking update typed in by staff (couriers without webhooks). */
export class ShipmentEventDto {
  @IsIn([
    ShipmentStatus.PICKED_UP,
    ShipmentStatus.IN_TRANSIT,
    ShipmentStatus.OUT_FOR_DELIVERY,
    ShipmentStatus.DELIVERED,
    ShipmentStatus.FAILED_ATTEMPT,
    ShipmentStatus.RTO_INITIATED,
    ShipmentStatus.RTO_DELIVERED,
    ShipmentStatus.LOST,
  ])
  status!: ShipmentStatus;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(300)
  note?: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(120)
  location?: string;
}

export class ReattemptDto {
  @Matches(DATE)
  date!: string;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  note!: string;
}

export class ReasonDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

export class ManifestQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(['OPEN', 'HANDED_OVER'])
  status?: 'OPEN' | 'HANDED_OVER';
}

export class CreateManifestDto {
  @IsUUID()
  warehouseId!: string;

  @IsUUID()
  courierId!: string;

  /** Leave empty for every booked shipment of this courier. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  shipmentIds?: string[];
}

export class HandoverDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  handedTo!: string;

  @IsOptional()
  @Transform(upper)
  @Transform(empty)
  @Matches(/^[A-Z0-9 -]{4,20}$/, { message: 'Use the number plate as written' })
  vehicleNumber?: string;
}

/* Hyperlocal dispatch and riders */

export class RiderDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @Matches(/^\+?\d{10,15}$/, { message: 'Use a 10-digit mobile number' })
  mobile!: string;

  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(40)
  vehicle?: string;

  /** Staff email of the rider's login for the rider app. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() || undefined : value))
  @IsString()
  @MaxLength(160)
  loginEmail?: string;

  @IsBoolean()
  active = true;
}

export class AssignDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsUUID('4', { each: true })
  shipmentIds!: string[];

  @IsUUID()
  riderId!: string;
}

export class WarehouseQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;
}

/* Rider app */

export class RiderStatusDto {
  @IsBoolean()
  online!: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;
}

export class LocationDto {
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @Type(() => Number)
  @IsLongitude()
  lng!: number;
}

export class PickupScanDto {
  @Transform(upper)
  @IsString()
  @MinLength(4)
  @MaxLength(60)
  code!: string;
}

/** Sent as multipart form fields with an optional photo. */
export class DeliverDto {
  @IsOptional()
  @Transform(empty)
  @Matches(/^\d{4}$/, { message: 'The OTP has 4 digits' })
  otp?: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  receivedBy!: string;

  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  collectedCod?: boolean;
}

/* Returns */

export class ReturnsQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Transform(empty)
  @IsIn(['pickup', 'in_transit', 'inspect', 'done'])
  stage?: 'pickup' | 'in_transit' | 'inspect' | 'done';
}

export class ReversePickupDto {
  @IsUUID()
  warehouseId!: string;

  @IsIn(['COURIER', 'HYPERLOCAL'])
  mode!: 'COURIER' | 'HYPERLOCAL';

  @ValidateIf((dto: ReversePickupDto) => dto.mode === 'COURIER')
  @IsUUID()
  courierId?: string;

  @ValidateIf((dto: ReversePickupDto) => dto.mode === 'COURIER')
  @Transform(upper)
  @Matches(/^[A-Z0-9-]{6,40}$/, { message: 'Use the AWB as printed' })
  awb?: string;

  @ValidateIf((dto: ReversePickupDto) => dto.mode === 'HYPERLOCAL')
  @IsUUID()
  riderId?: string;
}

export class InspectLineDto {
  @IsUUID()
  orderItemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;

  @IsIn(['RESTOCK', 'REFURBISH', 'SCRAP'])
  outcome!: 'RESTOCK' | 'REFURBISH' | 'SCRAP';

  /** Storage bin for restocked units; quarantine bin for refurbish. */
  @ValidateIf((dto: InspectLineDto) => dto.outcome !== 'SCRAP')
  @IsUUID()
  binId?: string;

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class InspectDto {
  @IsUUID()
  warehouseId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InspectLineDto)
  lines!: InspectLineDto[];

  @IsOptional()
  @Transform(trim)
  @Transform(empty)
  @IsString()
  @MaxLength(300)
  note?: string;
}
