import { ReturnStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { AdminListQuery } from '../../../middlewares/admin/admin-query';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ReturnListQuery extends AdminListQuery {
  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsEnum(ReturnStatus)
  status?: ReturnStatus;
}

/** Statuses staff can move a return to from the admin panel. */
export const ADMIN_RETURN_ACTIONS = [
  ReturnStatus.APPROVED,
  ReturnStatus.PICKED_UP,
  ReturnStatus.RECEIVED,
  ReturnStatus.REFUNDED,
  ReturnStatus.REJECTED,
] as const;

export class ReturnTransitionDto {
  @IsIn(ADMIN_RETURN_ACTIONS)
  to!: (typeof ADMIN_RETURN_ACTIONS)[number];

  @ValidateIf((dto: ReturnTransitionDto) => dto.to === ReturnStatus.REJECTED)
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add a short reason for the customer' })
  @MaxLength(300)
  reason?: string;

  /** Gateway refund ID for refunds to the original payment method. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  refundReference?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  note?: string;
}
