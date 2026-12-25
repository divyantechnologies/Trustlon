import { Transform, Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ScanDto {
  /** The code printed on the label (QR or NFC). */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @MinLength(6)
  @MaxLength(64)
  @Matches(/^[A-Z0-9-]+$/, { message: 'Enter the code exactly as printed on the label' })
  code!: string;

  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'PIN codes have 6 digits' })
  pincode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  /** A random ID the app keeps per device; only its hash is stored. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceId?: string;
}
