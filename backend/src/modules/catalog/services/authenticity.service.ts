import { Injectable } from '@nestjs/common';
import { RecallStatus, ScanAlertReason, ScanResult, SigningKeyStatus } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { ScanDto } from '../dto/authenticity.dto';

/** A code scanned by this many different devices, or in this many cities, looks copied. */
export const DUPLICATE_DEVICES = 5;
export const DUPLICATE_CITIES = 3;

const MESSAGES: Record<ScanResult, string> = {
  GENUINE: 'Genuine product. This code was issued by the brand.',
  UNKNOWN_CODE: 'We couldn’t find this code. The product may not be genuine; please report it.',
  DUPLICATE:
    'This code has been scanned in many places. It may have been copied; please report it.',
  RECALLED: 'This product has been recalled by the brand. Please stop using it.',
  REVOKED_KEY: 'This code was signed with a key the brand has withdrawn. Please report it.',
};

/**
 * Customers scan the code on a product to check it is genuine (panel design page 8). Every scan
 * is recorded for the scan map, and suspicious codes raise alerts for Trust and safety.
 */
@Injectable()
export class AuthenticityService {
  constructor(private readonly prisma: PrismaService) {}

  async scan(dto: ScanDto) {
    const code = dto.code;
    const now = new Date();
    const place = dto.pincode
      ? await this.prisma.pincode.findUnique({
          where: { pincode: dto.pincode },
          select: { city: true, state: true, latitude: true, longitude: true },
        })
      : null;
    const deviceHash = dto.deviceId
      ? createHash('sha256').update(dto.deviceId).digest('hex').slice(0, 64)
      : null;
    const unit = await this.prisma.serializedUnit.findUnique({
      where: { code },
      include: { organization: { select: { id: true, name: true, trustlonId: true } } },
    });

    let result: ScanResult = ScanResult.GENUINE;
    let alert: ScanAlertReason | null = null;
    let recall: { title: string; reason: string } | null = null;
    let devices = 0;
    let cities: string[] = [];

    if (!unit) {
      result = ScanResult.UNKNOWN_CODE;
      alert = ScanAlertReason.UNKNOWN_CODE;
    } else {
      const revoked = unit.keyFingerprint
        ? await this.prisma.brandSigningKey.findFirst({
            where: { fingerprint: unit.keyFingerprint, status: SigningKeyStatus.REVOKED },
            select: { id: true },
          })
        : null;
      const activeRecall = unit.productId
        ? await this.prisma.recall.findFirst({
            where: {
              productId: unit.productId,
              status: RecallStatus.ACTIVE,
              OR: [{ batch: null }, { batch: unit.batch }],
            },
            select: { title: true, reason: true },
          })
        : null;
      const previous = await this.prisma.productScan.findMany({
        where: { code },
        select: { deviceHash: true, city: true },
        take: 1000,
      });
      devices = new Set([...previous.map((p) => p.deviceHash), deviceHash].filter(Boolean)).size;
      cities = [
        ...new Set(
          [...previous.map((p) => p.city), place?.city].filter((c): c is string => Boolean(c)),
        ),
      ];
      if (revoked) {
        result = ScanResult.REVOKED_KEY;
        alert = ScanAlertReason.REVOKED_KEY;
      } else if (activeRecall) {
        result = ScanResult.RECALLED;
        alert = ScanAlertReason.RECALLED_UNIT;
        recall = activeRecall;
      } else if (cities.length >= DUPLICATE_CITIES) {
        result = ScanResult.DUPLICATE;
        alert = ScanAlertReason.MANY_CITIES;
      } else if (devices >= DUPLICATE_DEVICES) {
        result = ScanResult.DUPLICATE;
        alert = ScanAlertReason.MANY_SCANS;
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.productScan.create({
        data: {
          code,
          organizationId: unit?.organizationId ?? null,
          productId: unit?.productId ?? null,
          result,
          pincode: dto.pincode ?? null,
          city: place?.city ?? null,
          state: place?.state ?? null,
          latitude: dto.latitude ?? place?.latitude ?? null,
          longitude: dto.longitude ?? place?.longitude ?? null,
          deviceHash,
          scannedAt: now,
        },
      });
      if (unit && !unit.firstScannedAt)
        await tx.serializedUnit.update({ where: { id: unit.id }, data: { firstScannedAt: now } });
      if (alert) {
        const scanCount = await tx.productScan.count({ where: { code } });
        await tx.scanAlert.upsert({
          where: { code_reason: { code, reason: alert } },
          create: {
            code,
            reason: alert,
            organizationId: unit?.organizationId ?? null,
            productId: unit?.productId ?? null,
            scanCount,
            cityCount: Math.max(1, cities.length),
            cities: cities.slice(0, 20),
            firstScanAt: now,
            lastScanAt: now,
          },
          update: {
            scanCount,
            cityCount: Math.max(1, cities.length),
            cities: cities.slice(0, 20),
            lastScanAt: now,
          },
        });
      }
    });

    return {
      code,
      result,
      genuine: result === ScanResult.GENUINE,
      message: MESSAGES[result],
      brand: unit
        ? { name: unit.organization.name, trustlonId: unit.organization.trustlonId }
        : null,
      product: unit ? { name: unit.productName, batch: unit.batch } : null,
      firstScannedAt: unit?.firstScannedAt ?? null,
      recall,
    };
  }
}
