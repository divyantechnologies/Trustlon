import {
  Body,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ReturnStatus } from '@prisma/client';
import type { Request, Response } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { PermissionsService } from '../../../common/admin/permissions.service';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import { ReturnListQuery, ReturnTransitionDto } from '../dto/admin-returns.dto';
import { AdminReturnsService } from '../services/admin-returns.service';

/** Returns & Refunds (SRS Module 3, 3.4.3). */
@AdminController('returns')
export class AdminReturnsController {
  constructor(
    private readonly returns: AdminReturnsService,
    private readonly permissions: PermissionsService,
  ) {}

  @Get()
  @Can('orders', 'view')
  list(@Query() query: ReturnListQuery) {
    return this.returns.list(query);
  }

  @Get(':id')
  @Can('orders', 'view')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.returns.detail(id);
  }

  @Get(':id/photos/:photoId')
  @Can('orders', 'view')
  async photo(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.returns.photo(id, photoId);
    res.set({ 'Content-Type': file.contentType, 'Cache-Control': 'private, max-age=300' });
    return new StreamableFile(file.content);
  }

  /** Approve, mark picked up or received, reject, or refund. Refunds need orders:approve. */
  @Post(':id/transition')
  @Can('orders', 'edit')
  async transition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnTransitionDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    if (dto.to === ReturnStatus.REFUNDED) await this.permissions.assert(user, 'orders:approve');
    return this.returns.transition(id, dto, actorOf(user, req));
  }
}
