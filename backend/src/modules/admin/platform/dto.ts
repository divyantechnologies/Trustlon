import {
  ApprovalStatus,
  DataRequestStatus,
  DataRequestType,
  OrgApplicationStatus,
  OrgStatus,
  OrgType,
  PartnerType,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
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
} from 'class-validator';
import { AdminListQuery } from '../../../middlewares/admin/admin-query';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const empty = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const bool = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/* Organizations */

export class OrgListQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsIn([OrgType.BRAND, OrgType.PARTNER])
  orgType?: OrgType;

  @IsOptional()
  @Transform(empty)
  @IsEnum(PartnerType)
  partnerType?: PartnerType;

  @IsOptional()
  @Transform(empty)
  @IsEnum(OrgStatus)
  status?: OrgStatus;

  @IsOptional()
  @Transform(empty)
  @IsEnum(OrgApplicationStatus)
  applicationStatus?: OrgApplicationStatus;

  /** "open" = submitted, under review or waiting for more information. */
  @IsOptional()
  @IsIn(['open'])
  application?: 'open';

  @IsOptional()
  @IsIn(['newest', 'featured'])
  sort?: 'newest' | 'featured';
}

export class CreateOrganizationDto {
  @IsIn([OrgType.BRAND, OrgType.PARTNER])
  orgType!: OrgType;

  @IsOptional()
  @IsEnum(PartnerType)
  partnerType?: PartnerType;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  legalName?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || undefined : value,
  )
  @Matches(GSTIN, { message: 'Enter a valid 15-character GSTIN' })
  gstin?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || undefined : value,
  )
  @Matches(PAN, { message: 'Enter a valid PAN' })
  pan?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  contactName?: string;

  @IsOptional()
  @Transform(empty)
  @IsEmail()
  @MaxLength(254)
  contactEmail?: string;

  @IsOptional()
  @Transform(trim)
  @Matches(/^\+?\d{10,15}$/, { message: 'Enter a mobile number' })
  contactMobile?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  state?: string;
}

export class UpdateOrganizationDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  legalName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  contactName?: string;

  @IsOptional()
  @Transform(empty)
  @IsEmail()
  contactEmail?: string;

  @IsOptional()
  @Transform(trim)
  @Matches(/^\+?\d{10,15}$/, { message: 'Enter a mobile number' })
  contactMobile?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  state?: string;

  @IsOptional()
  @IsEnum(PartnerType)
  partnerType?: PartnerType;

  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(999)
  featuredOrder?: number;

  /** Null removes the plan. */
  @IsOptional()
  @IsUUID()
  planId?: string | null;
}

export class ApplicationDecisionDto {
  @IsIn(['APPROVE', 'REJECT', 'MORE_INFO', 'UNDER_REVIEW'])
  decision!: 'APPROVE' | 'REJECT' | 'MORE_INFO' | 'UNDER_REVIEW';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class OrgStatusDto {
  @IsEnum(OrgStatus)
  status!: OrgStatus;

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add a short reason' })
  @MaxLength(300)
  reason!: string;
}

export class OrgDocumentDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  kind!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  number?: string;

  @IsOptional()
  @Transform(empty)
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  expiresAt?: string;

  @IsOptional()
  @IsBoolean()
  verified?: boolean;
}

export class ReverificationQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days = 30;
}

export class RevokeKeyDto {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add a short reason' })
  @MaxLength(300)
  reason!: string;
}

/* Approvals */

export class ApprovalListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(ApprovalStatus)
  status?: ApprovalStatus;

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

export class ApprovalDecisionDto {
  @IsBoolean()
  approve!: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ApprovalPolicyDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  thresholdPaise?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  checkerRoleKey?: string;
}

/* Roles and grants */

export class RoleDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  description?: string;

  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  permissions!: string[];
}

export class GrantsDto {
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  roleKeys!: string[];

  /** Optional end date for the grants, YYYY-MM-DD. */
  @IsOptional()
  @Transform(empty)
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  expiresOn?: string;
}

/* Catalog compliance */

export const COMPLIANCE_REQUIREMENTS = [
  'FSSAI',
  'BIS',
  'DRUG_LICENCE',
  'LEGAL_METROLOGY',
  'OTHER',
] as const;

export class ComplianceRuleDto {
  @IsUUID()
  categoryId!: string;

  @IsIn(COMPLIANCE_REQUIREMENTS)
  requirement!: (typeof COMPLIANCE_REQUIREMENTS)[number];

  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  declarations!: string[];

  @IsOptional()
  @IsBoolean()
  holdListings?: boolean;
}

/* Tax and compliance */

export class DataRequestQuery extends AdminListQuery {
  @IsOptional()
  @Transform(empty)
  @IsEnum(DataRequestStatus)
  status?: DataRequestStatus;
}

export class CreateDataRequestDto {
  /** Customer email or mobile. */
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(254)
  customer!: string;

  @IsEnum(DataRequestType)
  type!: DataRequestType;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  details?: string;
}

export class ResolveDataRequestDto {
  @IsIn([DataRequestStatus.DONE, DataRequestStatus.REJECTED])
  status!: DataRequestStatus;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  resolution!: string;
}

export class GrievanceQuery extends AdminListQuery {
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  breachedOnly?: boolean;
}

export class AcknowledgeDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  message!: string;
}

/* Plans */

export class PlanDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9_]{2,30}$/, { message: 'Use capital letters, digits and _' })
  code!: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  monthlyPaise!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  serializedUnitsIncluded!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  apiCallsIncluded!: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/* Label vendors */

export class LabelVendorDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || undefined : value,
  )
  @Matches(GSTIN, { message: 'Enter a valid 15-character GSTIN' })
  gstin?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(160)
  contact?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/* Analytics */

export class AnalyticsQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  months = 12;

  @IsOptional()
  @IsIn(['json', 'csv'])
  format?: 'json' | 'csv';
}

export class SlaQuery {
  @IsOptional()
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(DATE, { message: 'Use YYYY-MM-DD' })
  to?: string;
}
