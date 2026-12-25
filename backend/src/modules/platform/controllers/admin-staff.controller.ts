import {
  Body,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { Request, Response } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { sendCsv } from '../../../utils/csv';
import { AdminController, Can, SuperAdminOnly } from '../../../common/decorators/admin.decorators';
import { PermissionsService } from '../../../common/admin/permissions.service';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import { ReasonDto } from '../../../common/dto/admin-shared.dto';
import { AuditQuery, CreateStaffDto, RolePermissionsDto, UpdateStaffDto } from '../dto/staff.dto';
import { AdminStaffService } from '../services/staff.service';

@AdminController('')
export class AdminStaffController {
  constructor(
    private readonly staff: AdminStaffService,
    private readonly permissions: PermissionsService,
  ) {}

  @Get('staff')
  @Can('staff', 'view')
  list() {
    return this.staff.list();
  }

  @Post('staff')
  @Can('staff', 'create')
  create(@Body() dto: CreateStaffDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.staff.create(dto, actorOf(user, req));
  }

  @Patch('staff/:id')
  @Can('staff', 'edit')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.staff.update(id, dto, actorOf(user, req));
  }

  @Post('staff/:id/reset-2fa')
  @Can('staff', 'edit')
  @HttpCode(HttpStatus.OK)
  resetTwoFactor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.staff.resetTwoFactor(id, dto.reason, actorOf(user, req));
  }

  @Post('staff/:id/reset-password')
  @Can('staff', 'edit')
  @HttpCode(HttpStatus.OK)
  resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.staff.resetPassword(id, dto.reason, actorOf(user, req));
  }

  @Get('roles')
  @Can('staff', 'view')
  roles() {
    return this.staff.roles();
  }

  @Patch('roles/:role')
  @SuperAdminOnly()
  setRole(
    @Param('role', new ParseEnumPipe(UserRole)) role: UserRole,
    @Body() dto: RolePermissionsDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.staff.setRole(role, dto.permissions, actorOf(user, req));
  }

  @Post('roles/:role/reset')
  @SuperAdminOnly()
  @HttpCode(HttpStatus.OK)
  resetRole(
    @Param('role', new ParseEnumPipe(UserRole)) role: UserRole,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.staff.resetRole(role, actorOf(user, req));
  }

  @Get('audit-log')
  @Can('audit', 'view')
  async audit(
    @Query() query: AuditQuery,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv') {
      await this.permissions.assert(user, 'audit:export');
      return sendCsv(res, 'audit-log.csv', (await this.staff.auditLog(query)) as string);
    }
    return this.staff.auditLog(query);
  }
}
