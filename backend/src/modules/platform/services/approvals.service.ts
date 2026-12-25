import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApprovalStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import { PermissionsService } from '../../../common/admin/permissions.service';

type Handler = (
  request: { entityId: string; newValue: Prisma.JsonValue | null },
  checker: Actor,
) => Promise<void>;

/**
 * Maker-checker (panel design page 9): a risky action becomes an approval request, a second
 * person holding the checker role approves it, and only then does it run. The maker can never
 * approve their own request.
 */
@Injectable()
export class ApprovalsService {
  private readonly handlers = new Map<string, Handler>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  /** Services register what to run once an action is approved. */
  register(action: string, handler: Handler): void {
    this.handlers.set(action, handler);
  }

  /** The policy for an action when it is switched on and the amount needs approval. */
  async policyFor(action: string, amountPaise?: number) {
    const policy = await this.prisma.approvalPolicy.findUnique({ where: { action } });
    if (!policy?.enabled) return null;
    if (policy.thresholdPaise !== null && (amountPaise ?? 0) <= policy.thresholdPaise) return null;
    return policy;
  }

  async request(
    input: {
      action: string;
      entity: string;
      entityId: string;
      summary: string;
      oldValue?: unknown;
      newValue?: unknown;
      proof?: string;
    },
    maker: Actor,
  ) {
    const open = await this.prisma.approvalRequest.findFirst({
      where: { action: input.action, entityId: input.entityId, status: ApprovalStatus.PENDING },
      select: { id: true },
    });
    if (open) throw new ConflictException('This is already waiting for approval');
    const makerUser = await this.prisma.user.findUnique({
      where: { id: maker.id },
      select: { fullName: true },
    });
    const created = await this.prisma.approvalRequest.create({
      data: {
        action: input.action,
        entity: input.entity,
        entityId: input.entityId,
        summary: input.summary.slice(0, 300),
        oldValue: (input.oldValue ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        newValue: (input.newValue ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        proof: input.proof?.slice(0, 500),
        makerId: maker.id,
        makerName: makerUser?.fullName ?? null,
      },
    });
    await this.audit.log(maker, {
      action: 'approval.request',
      entity: input.entity,
      entityId: input.entityId,
      summary: input.summary,
      after: input.newValue,
    });
    return { approvalRequestId: created.id, pending: true as const };
  }

  async list(status: ApprovalStatus | undefined, page: number, pageSize: number) {
    const where: Prisma.ApprovalRequestWhereInput = status ? { status } : {};
    const [items, total, pending] = await Promise.all([
      this.prisma.approvalRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.approvalRequest.count({ where }),
      this.prisma.approvalRequest.count({ where: { status: ApprovalStatus.PENDING } }),
    ]);
    const policies = await this.prisma.approvalPolicy.findMany();
    const byAction = new Map(policies.map((p) => [p.action, p]));
    return {
      items: items.map((r) => ({
        ...r,
        label: byAction.get(r.action)?.label ?? r.action,
        checkerRoleKey: byAction.get(r.action)?.checkerRoleKey ?? null,
      })),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      pending,
    };
  }

  async decide(id: string, approve: boolean, note: string | undefined, checker: Actor) {
    const request = await this.prisma.approvalRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Approval request not found');
    if (request.status !== ApprovalStatus.PENDING)
      throw new ConflictException('This request was already decided');
    if (request.makerId === checker.id)
      throw new ForbiddenException('You made this request, so someone else has to decide it');
    const policy = await this.prisma.approvalPolicy.findUnique({
      where: { action: request.action },
    });
    const keys = await this.permissions.roleKeys(checker.id);
    const allowed =
      checker.role === 'SUPER_ADMIN' ||
      keys.includes('platform_owner') ||
      (policy && keys.includes(policy.checkerRoleKey));
    if (!allowed)
      throw new ForbiddenException(
        `Only a ${policy?.checkerRoleKey.replace(/_/g, ' ') ?? 'platform owner'} can decide this`,
      );
    if (!approve && !note?.trim()) throw new BadRequestException('Add a reason for rejecting');

    if (approve) {
      const handler = this.handlers.get(request.action);
      if (!handler) throw new BadRequestException('This action can’t be run from here yet');
      await handler({ entityId: request.entityId, newValue: request.newValue }, checker);
    }
    const checkerUser = await this.prisma.user.findUnique({
      where: { id: checker.id },
      select: { fullName: true },
    });
    const updated = await this.prisma.approvalRequest.update({
      where: { id },
      data: {
        status: approve ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
        checkerId: checker.id,
        checkerName: checkerUser?.fullName ?? null,
        decisionNote: note?.slice(0, 500) ?? null,
        decidedAt: new Date(),
      },
    });
    await this.audit.log(checker, {
      action: approve ? 'approval.approve' : 'approval.reject',
      entity: request.entity,
      entityId: request.entityId,
      summary: request.summary,
      reason: note,
    });
    return updated;
  }

  policies() {
    return this.prisma.approvalPolicy.findMany({ orderBy: { label: 'asc' } });
  }

  async updatePolicy(
    id: string,
    data: { enabled?: boolean; thresholdPaise?: number | null; checkerRoleKey?: string },
    actor: Actor,
  ) {
    const before = await this.prisma.approvalPolicy.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Policy not found');
    if (data.checkerRoleKey) {
      const role = await this.prisma.role.findUnique({ where: { key: data.checkerRoleKey } });
      if (!role) throw new BadRequestException('Unknown role');
    }
    const after = await this.prisma.approvalPolicy.update({ where: { id }, data });
    await this.audit.log(actor, {
      action: 'approval_policy.update',
      entity: 'approval_policy',
      entityId: id,
      summary: before.label,
      before,
      after,
    });
    return after;
  }
}
