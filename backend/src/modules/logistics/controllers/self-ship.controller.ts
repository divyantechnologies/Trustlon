import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { InvoiceService } from '../../orders/services/invoice.service';
import {
  AdminSelfShipSellerDto,
  SelfShipCancelDto,
  SelfShipPackDto,
  SelfShipQuery,
  SelfShipRemitDto,
  SelfShipShipDto,
  SelfShipTrackDto,
  SellerProductDto,
  SellerProductsQuery,
  SellerScopeQuery,
  SellerSelfShipSettingsDto,
} from '../dto/self-ship.dto';
import { SelfShipScope, SelfShipService } from '../services/self-ship.service';

/** Trustlon staff: every seller's self-ship orders, deadlines, cash on delivery and performance. */
@AdminController('logistics/self-ship')
export class SelfShipAdminController {
  constructor(private readonly selfShip: SelfShipService) {}

  private scope(user: AuthUser, req: Request): SelfShipScope {
    return { vendorIds: null, actor: actorOf(user, req) };
  }

  @Get()
  @Can('shipments', 'view')
  list(@Query() query: SelfShipQuery, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.list(this.scope(user, req), query);
  }

  @Get('summary')
  @Can('shipments', 'view')
  summary(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.summary(this.scope(user, req));
  }

  @Get('sellers')
  @Can('shipments', 'view')
  scorecards(@Query() query: SellerScopeQuery, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.scorecards(this.scope(user, req), query.vendorId);
  }

  @Get('seller-search')
  @Can('shipments', 'view')
  sellers(@Query('q') q = '') {
    return this.selfShip.sellers(String(q).trim().slice(0, 80));
  }

  @Patch('sellers/:vendorId')
  @Can('shipments', 'edit')
  saveSeller(
    @Param('vendorId', ParseUUIDPipe) vendorId: string,
    @Body() dto: AdminSelfShipSellerDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.selfShip.saveSellerByAdmin(vendorId, dto, actorOf(user, req));
  }

  @Get('sellers/:vendorId/settings')
  @Can('shipments', 'view')
  sellerSettings(@Param('vendorId', ParseUUIDPipe) vendorId: string) {
    return this.selfShip.settings(vendorId);
  }

  @Post('cod/remit')
  @HttpCode(HttpStatus.OK)
  @Can('shipments', 'edit')
  remit(@Body() dto: SelfShipRemitDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.remitCod(dto.ids, dto.reference, actorOf(user, req));
  }

  @Get(':id')
  @Can('shipments', 'view')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.detail(id, this.scope(user, req));
  }

  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  @Can('shipments', 'edit')
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.accept(id, this.scope(user, req));
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Can('shipments', 'edit')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfShipCancelDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.cancel(id, dto, this.scope(user, req));
  }

  @Post(':id/pack')
  @HttpCode(HttpStatus.OK)
  @Can('shipments', 'edit')
  pack(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfShipPackDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.pack(id, dto, this.scope(user, req));
  }

  @Post(':id/ship')
  @HttpCode(HttpStatus.OK)
  @Can('shipments', 'edit')
  ship(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfShipShipDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.ship(id, dto, this.scope(user, req));
  }

  @Post(':id/picked-up')
  @HttpCode(HttpStatus.OK)
  @Can('shipments', 'edit')
  pickedUp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.pickedUp(id, this.scope(user, req));
  }

  @Post(':id/track')
  @HttpCode(HttpStatus.OK)
  @Can('shipments', 'edit')
  track(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfShipTrackDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.track(id, dto, this.scope(user, req));
  }
}

/**
 * The seller's side of self-ship (seller panel). Any signed-in account that owns a seller store can
 * use it, only for its own stores.
 */
@Controller('seller/self-ship')
@UseGuards(JwtAuthGuard)
export class SellerSelfShipController {
  constructor(
    private readonly selfShip: SelfShipService,
    private readonly invoices: InvoiceService,
  ) {}

  private scope(user: AuthUser, req: Request, vendorId?: string) {
    return this.selfShip.sellerScope(user.id, actorOf(user, req), vendorId);
  }

  /** The signed-in seller's stores and today's numbers. */
  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  async me(@Query() query: SellerScopeQuery, @CurrentUser() user: AuthUser, @Req() req: Request) {
    const stores = await this.selfShip.ownedVendors(user.id);
    if (!stores.length) return { stores, summary: null };
    const scope = await this.scope(user, req, query.vendorId);
    return { stores, summary: await this.selfShip.summary(scope) };
  }

  @Get('orders')
  @Header('Cache-Control', 'private, no-store')
  async list(@Query() query: SelfShipQuery, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.list(await this.scope(user, req, query.vendorId), query);
  }

  @Get('orders/:id')
  @Header('Cache-Control', 'private, no-store')
  async detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.detail(id, await this.scope(user, req));
  }

  @Post('orders/:id/accept')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.accept(id, await this.scope(user, req));
  }

  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfShipCancelDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.cancel(id, dto, await this.scope(user, req));
  }

  @Post('orders/:id/pack')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async pack(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfShipPackDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.pack(id, dto, await this.scope(user, req));
  }

  @Post('orders/:id/ship')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async ship(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfShipShipDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.ship(id, dto, await this.scope(user, req));
  }

  @Post('orders/:id/picked-up')
  @HttpCode(HttpStatus.OK)
  async pickedUp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.pickedUp(id, await this.scope(user, req));
  }

  @Post('orders/:id/track')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async track(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SelfShipTrackDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.track(id, dto, await this.scope(user, req));
  }

  /** Tax invoice to print and pack with the parcel. */
  @Get('orders/:id/invoice')
  async invoice(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const scope = await this.scope(user, req);
    const order = await this.selfShip.detail(id, scope);
    const file = await this.invoices.pdfForSeller(order.seller.id, id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${file.fileName}"`,
      'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(file.content);
  }

  @Get('settings')
  @Header('Cache-Control', 'private, no-store')
  async settings(@Query() query: SellerScopeQuery, @CurrentUser() user: AuthUser, @Req() req: Request) {
    const scope = await this.scope(user, req, query.vendorId);
    return this.selfShip.settings(scope.vendorIds![0]);
  }

  @Put('settings')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async saveSettings(
    @Query() query: SellerScopeQuery,
    @Body() dto: SellerSelfShipSettingsDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const scope = await this.scope(user, req, query.vendorId);
    return this.selfShip.saveSettings(scope.vendorIds![0], dto);
  }

  @Get('performance')
  @Header('Cache-Control', 'private, no-store')
  async performance(@Query() query: SellerScopeQuery, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.selfShip.scorecards(await this.scope(user, req, query.vendorId));
  }

  @Get('products')
  @Header('Cache-Control', 'private, no-store')
  async products(@Query() query: SellerProductsQuery, @CurrentUser() user: AuthUser, @Req() req: Request) {
    const scope = await this.scope(user, req, query.vendorId);
    return this.selfShip.products(scope.vendorIds!, query);
  }

  @Patch('products/:id')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async saveProduct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SellerProductDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const scope = await this.scope(user, req);
    return this.selfShip.saveProduct(scope.vendorIds!, id, dto);
  }
}
