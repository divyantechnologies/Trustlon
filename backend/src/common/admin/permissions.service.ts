import { ForbiddenException, Injectable } from '@nestjs/common';
import { MembershipStatus, OrgType, UserRole } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { ALL_PERMISSIONS, DEFAULT_PERMISSIONS, Permission } from './permissions';

const CACHE_MS = 30_000;

/** Who is asking: a staff user, or (for older call sites) just a role. */
export type Subject = UserRole | { id: string; role: UserRole };

/**
 * Permissions for staff. A staff member with platform role grants (Settings › Staff, panel design
 * page 9) gets the union of those roles; anyone without grants falls back to the old role matrix.
 */
@Injectable()
export class PermissionsService {
  private cache: { value: Map<UserRole, Set<Permission>>; until: number } | null = null;
  private grants = new Map<
    string,
    { keys: string[]; permissions: Set<Permission>; until: number }
  >();

  constructor(private readonly prisma: PrismaService) {}

  async forRole(role: UserRole): Promise<Permission[]> {
    if (role === UserRole.SUPER_ADMIN) return ALL_PERMISSIONS;
    const matrix = await this.matrix();
    return [...(matrix.get(role) ?? [])];
  }

  /** Effective permissions of a staff member. */
  async forUser(user: { id: string; role: UserRole }): Promise<Permission[]> {
    const granted = await this.granted(user.id);
    if (granted.keys.length) return [...granted.permissions];
    return this.forRole(user.role);
  }

  /** Platform role keys held by a user (empty when they only have an old role). */
  async roleKeys(userId: string): Promise<string[]> {
    return (await this.granted(userId)).keys;
  }

  async has(subject: Subject, permission: Permission): Promise<boolean> {
    if (typeof subject === 'string') {
      if (subject === UserRole.SUPER_ADMIN) return true;
      return (await this.matrix()).get(subject)?.has(permission) ?? false;
    }
    const granted = await this.granted(subject.id);
    if (granted.keys.length) return granted.permissions.has(permission);
    return this.has(subject.role, permission);
  }

  /** For checks inside a route, e.g. CSV export needs "orders:export" on top of "orders:view". */
  async assert(subject: Subject, permission: Permission): Promise<void> {
    if (!(await this.has(subject, permission)))
      throw new ForbiddenException('Your role does not allow this');
  }

  clear(userId?: string): void {
    this.cache = null;
    if (userId) this.grants.delete(userId);
    else this.grants.clear();
  }

  private async granted(userId: string) {
    const hit = this.grants.get(userId);
    if (hit && hit.until > Date.now()) return hit;
    const now = new Date();
    const rows = await this.prisma.roleGrant.findMany({
      where: {
        membership: {
          userId,
          status: MembershipStatus.ACTIVE,
          organization: { orgType: OrgType.PLATFORM },
        },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { role: { select: { key: true, permissions: true } } },
    });
    const permissions = new Set<Permission>();
    for (const row of rows)
      for (const p of row.role.permissions)
        if (ALL_PERMISSIONS.includes(p as Permission)) permissions.add(p as Permission);
    const value = { keys: rows.map((r) => r.role.key), permissions, until: Date.now() + CACHE_MS };
    this.grants.set(userId, value);
    return value;
  }

  private async matrix(): Promise<Map<UserRole, Set<Permission>>> {
    if (this.cache && this.cache.until > Date.now()) return this.cache.value;
    const rows = await this.prisma.rolePermission.findMany();
    const saved = new Map(rows.map((row) => [row.role, row.permissions]));
    const value = new Map<UserRole, Set<Permission>>();
    for (const role of Object.values(UserRole)) {
      const list = saved.get(role) ?? DEFAULT_PERMISSIONS[role];
      value.set(
        role,
        new Set(list.filter((x): x is Permission => ALL_PERMISSIONS.includes(x as Permission))),
      );
    }
    this.cache = { value, until: Date.now() + CACHE_MS };
    return value;
  }
}
