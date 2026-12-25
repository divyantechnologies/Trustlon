import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MembershipStatus, OrgType, PanelApp, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { Actor, AuditService } from '../../../common/admin/audit.service';
import {
  ADMIN_ACTIONS,
  ADMIN_MODULES,
  ALL_PERMISSIONS,
  MODULE_ACTIONS,
  Permission,
  STAFF_ROLES,
} from '../../../common/admin/permissions';
import { PermissionsService } from '../../../common/admin/permissions.service';
import { GrantsDto, RoleDto } from '../dto/platform.dto';

/**
 * Platform roles and who holds them (panel design pages 9 and 10). System roles come from the
 * design and can't be edited; custom roles never hold more than the person creating them.
 */
@Injectable()
export class AccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  private async platformOrg() {
    const org = await this.prisma.organization.findFirst({ where: { orgType: OrgType.PLATFORM } });
    if (!org) throw new NotFoundException('Run the latest database migration first');
    return org;
  }

  async roles() {
    const roles = await this.prisma.role.findMany({
      where: { panel: PanelApp.PLATFORM_ADMIN },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { grants: true } } },
    });
    return {
      modules: ADMIN_MODULES.map((module) => ({ module, actions: MODULE_ACTIONS[module] })),
      actions: ADMIN_ACTIONS,
      roles: roles.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        permissions: r.permissions,
        members: r._count.grants,
        updatedAt: r.updatedAt,
      })),
    };
  }

  private async checkPermissions(permissions: string[], actor: Actor): Promise<Permission[]> {
    const unknown = permissions.find((p) => !ALL_PERMISSIONS.includes(p as Permission));
    if (unknown) throw new BadRequestException(`Unknown permission: ${unknown}`);
    const clean = [...new Set(permissions)] as Permission[];
    for (const p of [...clean]) {
      const view = `${p.split(':')[0]}:view` as Permission;
      if (!clean.includes(view)) clean.push(view);
    }
    // A custom role never holds more than the person creating it.
    const mine = new Set(await this.permissions.forUser(actor));
    const extra = clean.find((p) => !mine.has(p));
    if (extra) throw new ForbiddenException(`You can’t give a permission you don’t have: ${extra}`);
    return clean;
  }

  async createRole(dto: RoleDto, actor: Actor) {
    const permissions = await this.checkPermissions(dto.permissions, actor);
    const key = `custom_${dto.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40)}`;
    if (await this.prisma.role.findUnique({ where: { key } }))
      throw new BadRequestException('A role with this name already exists');
    const role = await this.prisma.role.create({
      data: {
        key,
        name: dto.name,
        description: dto.description,
        panel: PanelApp.PLATFORM_ADMIN,
        organizationId: (await this.platformOrg()).id,
        permissions,
        createdById: actor.id,
      },
    });
    await this.audit.log(actor, {
      action: 'role.create',
      entity: 'role',
      entityId: role.id,
      summary: role.name,
      after: { permissions },
    });
    return role;
  }

  async updateRole(id: string, dto: RoleDto, actor: Actor) {
    const role = await this.prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem)
      throw new BadRequestException('System roles come from the panel design and can’t be changed');
    const permissions = await this.checkPermissions(dto.permissions, actor);
    const updated = await this.prisma.role.update({
      where: { id },
      data: { name: dto.name, description: dto.description, permissions },
    });
    this.permissions.clear();
    await this.audit.log(actor, {
      action: 'role.update',
      entity: 'role',
      entityId: id,
      summary: role.name,
      before: { permissions: role.permissions },
      after: { permissions },
    });
    return updated;
  }

  async deleteRole(id: string, actor: Actor) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { grants: true } } },
    });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) throw new BadRequestException('System roles can’t be deleted');
    if (role._count.grants) throw new BadRequestException('Remove this role from its staff first');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.log(actor, {
      action: 'role.delete',
      entity: 'role',
      entityId: id,
      summary: role.name,
    });
  }

  /** Platform roles of every staff member (Settings › Staff). */
  async staffGrants() {
    const org = await this.platformOrg();
    const memberships = await this.prisma.membership.findMany({
      where: { organizationId: org.id, user: { role: { in: STAFF_ROLES }, deletedAt: null } },
      include: { grants: { include: { role: { select: { key: true, name: true } } } } },
    });
    return {
      items: memberships.map((m) => ({
        userId: m.userId,
        status: m.status,
        roles: m.grants.map((g) => ({
          key: g.role.key,
          name: g.role.name,
          expiresAt: g.expiresAt,
        })),
      })),
    };
  }

  /** Replaces a staff member's platform roles. Only roles the actor may hand out. */
  async setGrants(userId: string, dto: GrantsDto, actor: Actor) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !STAFF_ROLES.includes(user.role))
      throw new NotFoundException('Staff member not found');
    if (userId === actor.id)
      throw new ForbiddenException('Ask another admin to change your own roles');
    const org = await this.platformOrg();
    const roles = await this.prisma.role.findMany({
      where: { key: { in: dto.roleKeys }, panel: PanelApp.PLATFORM_ADMIN },
    });
    if (roles.length !== new Set(dto.roleKeys).size) throw new BadRequestException('Unknown role');
    // The platform owner assigns every platform role (panel design page 10); anyone else can
    // only hand out roles within their own permissions.
    const owner =
      actor.role === 'SUPER_ADMIN' ||
      (await this.permissions.roleKeys(actor.id)).includes('platform_owner');
    if (!owner) {
      const mine = new Set(await this.permissions.forUser(actor));
      const tooMuch = roles.find((r) => r.permissions.some((p) => !mine.has(p as Permission)));
      if (tooMuch) throw new ForbiddenException(`You can’t give the role “${tooMuch.name}”`);
    }
    const expiresAt = dto.expiresOn ? new Date(`${dto.expiresOn}T23:59:59+05:30`) : null;
    const before = await this.staffRoleKeys(userId, org.id);
    await this.prisma.$transaction(async (tx) => {
      const membership = await tx.membership.upsert({
        where: { userId_organizationId: { userId, organizationId: org.id } },
        create: { userId, organizationId: org.id },
        update: { status: MembershipStatus.ACTIVE },
      });
      await tx.roleGrant.deleteMany({ where: { membershipId: membership.id } });
      if (roles.length)
        await tx.roleGrant.createMany({
          data: roles.map((r) => ({
            membershipId: membership.id,
            roleId: r.id,
            scope: 'PLATFORM' as const,
            expiresAt,
            grantedById: actor.id,
          })) satisfies Prisma.RoleGrantCreateManyInput[],
        });
      await this.audit.log(
        actor,
        {
          action: 'staff.roles',
          entity: 'staff',
          entityId: userId,
          summary: user.fullName,
          before: { roles: before },
          after: { roles: dto.roleKeys, expiresOn: dto.expiresOn ?? null },
        },
        tx,
      );
    });
    this.permissions.clear(userId);
    return { userId, roles: dto.roleKeys };
  }

  private async staffRoleKeys(userId: string, organizationId: string) {
    const grants = await this.prisma.roleGrant.findMany({
      where: { membership: { userId, organizationId } },
      select: { role: { select: { key: true } } },
    });
    return grants.map((g) => g.role.key);
  }
}
