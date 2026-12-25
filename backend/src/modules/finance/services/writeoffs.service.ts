import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus, CodRemittanceMethod, Prisma, WriteOffStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { toPage } from '../../../utils/pagination';
import { ApprovalsService } from '../../platform/services/approvals.service';
import { istToday } from '../../../common/dto/admin-shared.dto';
import { CodBankService } from './cod-bank.service';
import { CreateWriteOffDto, WriteOffQuery } from '../../support/dto/admin-support-ops.dto';

const ACTION = 'finance.write_off';

/**
 * Write-offs (panel design page 7, Finance controller "A: write-offs"). A finance executive
 * proposes writing off a partner's unpaid COD balance or a bank line that can't be explained;
 * a finance controller approves it before anything changes.
 */
@Injectable()
export class WriteOffsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly codBank: CodBankService,
  ) {
    this.approvals.register(ACTION, async ({ entityId }, checker) => {
      await this.apply(entityId, checker);
    });
  }

  async request(dto: CreateWriteOffDto, actor: Actor) {
    let data: Prisma.WriteOffUncheckedCreateInput;
    if (dto.kind === 'COD_BALANCE') {
      if (!dto.vendorId) throw new BadRequestException('Choose the partner');
      const owed = (await this.codBank.outstandingByVendor([dto.vendorId])).get(dto.vendorId) ?? 0;
      if (owed < 100) throw new BadRequestException('This partner owes nothing on COD');
      const amount = dto.amountPaise ?? owed;
      if (amount > owed)
        throw new BadRequestException({
          message: `The partner owes only ₹${(owed / 100).toLocaleString('en-IN')}`,
          field: 'amountPaise',
        });
      const vendor = await this.prisma.vendor.findUnique({
        where: { id: dto.vendorId },
        select: { displayName: true },
      });
      data = {
        kind: 'COD_BALANCE',
        vendorId: dto.vendorId,
        vendorName: vendor?.displayName.slice(0, 120) ?? null,
        amountPaise: amount,
        reason: dto.reason,
      };
    } else {
      if (!dto.bankLineId) throw new BadRequestException('Choose the bank line');
      const line = await this.prisma.bankStatementLine.findUnique({ where: { id: dto.bankLineId } });
      if (!line) throw new NotFoundException('Statement line not found');
      if (line.matchKind) throw new ConflictException('This line is already matched');
      data = {
        kind: 'BANK_LINE',
        bankLineId: line.id,
        amountPaise: line.creditPaise || line.debitPaise,
        reason: dto.reason,
      };
    }
    const open = await this.prisma.writeOff.findFirst({
      where: {
        status: WriteOffStatus.PENDING_APPROVAL,
        ...(data.vendorId ? { vendorId: data.vendorId } : { bankLineId: data.bankLineId }),
      },
      select: { id: true },
    });
    if (open) throw new ConflictException('A write-off for this is already waiting for approval');
    const staff = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    });
    const writeOff = await this.prisma.writeOff.create({
      data: { ...data, requestedById: actor.id, requestedByName: staff?.fullName ?? null },
    });
    await this.audit.log(actor, {
      action: 'write_off.request',
      entity: 'write_off',
      entityId: writeOff.id,
      summary: this.summary(writeOff),
      reason: dto.reason,
    });
    const policy = await this.approvals.policyFor(ACTION, writeOff.amountPaise);
    if (policy)
      await this.approvals.request(
        {
          action: ACTION,
          entity: 'write_off',
          entityId: writeOff.id,
          summary: this.summary(writeOff),
          newValue: { amountPaise: writeOff.amountPaise, kind: writeOff.kind },
          proof: dto.reason,
        },
        actor,
      );
    else await this.apply(writeOff.id, actor);
    return this.prisma.writeOff.findUniqueOrThrow({ where: { id: writeOff.id } });
  }

  private summary(w: { kind: string; amountPaise: number; vendorName: string | null }) {
    const amount = `₹${(w.amountPaise / 100).toLocaleString('en-IN')}`;
    return w.kind === 'COD_BALANCE'
      ? `Write off ${amount} COD owed by ${w.vendorName ?? 'a partner'}`
      : `Write off bank statement line of ${amount}`;
  }

  /** Runs once approved: the COD balance is closed, or the bank line is marked explained. */
  private async apply(id: string, actor: Actor) {
    const w = await this.prisma.writeOff.findUnique({ where: { id } });
    if (!w) throw new NotFoundException('Write-off not found');
    if (w.status !== WriteOffStatus.PENDING_APPROVAL)
      throw new ConflictException('This write-off was already decided');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      if (w.kind === 'COD_BALANCE' && w.vendorId)
        await tx.codRemittance.create({
          data: {
            vendorId: w.vendorId,
            vendorName: w.vendorName ?? 'Partner',
            amountPaise: w.amountPaise,
            method: CodRemittanceMethod.WRITTEN_OFF,
            receivedOn: new Date(`${istToday()}T00:00:00.000Z`),
            note: `Written off: ${w.reason}`.slice(0, 300),
            recordedById: actor.id,
          },
        });
      if (w.kind === 'BANK_LINE' && w.bankLineId)
        await tx.bankStatementLine.update({
          where: { id: w.bankLineId },
          data: {
            matchKind: 'WRITE_OFF',
            matchRef: 'Written off',
            matchNote: w.reason,
            matchedAt: now,
          },
        });
      await tx.writeOff.update({
        where: { id },
        data: { status: WriteOffStatus.APPROVED, decidedAt: now },
      });
      await this.audit.log(
        actor,
        { action: 'write_off.apply', entity: 'write_off', entityId: id, summary: this.summary(w) },
        tx,
      );
    });
  }

  async list(query: WriteOffQuery) {
    // Write-offs whose approval was turned down.
    const pending = await this.prisma.writeOff.findMany({
      where: { status: WriteOffStatus.PENDING_APPROVAL },
      select: { id: true },
    });
    if (pending.length) {
      const rejected = await this.prisma.approvalRequest.findMany({
        where: {
          action: ACTION,
          entityId: { in: pending.map((p) => p.id) },
          status: ApprovalStatus.REJECTED,
        },
        select: { entityId: true, decidedAt: true },
      });
      for (const r of rejected)
        await this.prisma.writeOff.update({
          where: { id: r.entityId },
          data: { status: WriteOffStatus.REJECTED, decidedAt: r.decidedAt },
        });
    }
    const where: Prisma.WriteOffWhereInput = query.status ? { status: query.status } : {};
    const [rows, total, approved] = await Promise.all([
      this.prisma.writeOff.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.writeOff.count({ where }),
      this.prisma.writeOff.aggregate({
        where: { status: WriteOffStatus.APPROVED },
        _sum: { amountPaise: true },
        _count: { _all: true },
      }),
    ]);
    const approvals = await this.prisma.approvalRequest.findMany({
      where: { action: ACTION, entityId: { in: rows.map((r) => r.id) } },
      orderBy: { createdAt: 'desc' },
      select: { entityId: true, checkerName: true, decisionNote: true },
    });
    const byId = new Map(approvals.map((a) => [a.entityId, a]));
    return {
      ...toPage(
        rows.map((r) => ({
          ...r,
          checkerName: byId.get(r.id)?.checkerName ?? null,
          decisionNote: byId.get(r.id)?.decisionNote ?? null,
        })),
        total,
        query.page,
        query.pageSize,
      ),
      summary: {
        approved: approved._count._all,
        approvedPaise: approved._sum.amountPaise ?? 0,
      },
    };
  }
}
