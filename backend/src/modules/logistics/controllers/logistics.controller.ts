import { Body, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import {
  AdjustmentQuery,
  CancelPickDto,
  ConfirmPickDto,
  CreateAdjustmentDto,
  CreateInboundDto,
  CreatePickListsDto,
  CreateWarehouseDto,
  CycleCountDto,
  DispatchDto,
  GenerateBinsDto,
  HoldDto,
  InboundQuery,
  LotQuery,
  MoveLotDto,
  PackDto,
  PickQuery,
  PutawayDto,
  ReceiveDto,
  ScanDto,
  WarehouseScope,
} from '../dto/warehouse.dto';
import { InboundService } from '../services/inbound.service';
import { InventoryService } from '../services/inventory.service';
import { DispatchService } from '../services/dispatch.service';
import { FulfilmentService } from '../services/fulfilment.service';
import { OutboundService } from '../services/outbound.service';
import { ReturnsOpsService } from '../services/returns-ops.service';
import { ShipmentsService } from '../services/shipments.service';
import { ReturnsQuery } from '../dto/shipping.dto';
import { WarehousesService } from '../services/warehouses.service';

/** Warehouse and Logistics panel (Module 5): Overview, Inbound, Inventory and Outbound. */
@AdminController('logistics')
export class LogisticsController {
  constructor(
    private readonly warehouses: WarehousesService,
    private readonly inbound: InboundService,
    private readonly inventory: InventoryService,
    private readonly outbound: OutboundService,
    private readonly shipments: ShipmentsService,
    private readonly riderDesk: DispatchService,
    private readonly returnsOps: ReturnsOpsService,
    private readonly fulfilment: FulfilmentService,
  ) {}

  /* Setup and overview */

  @Get('overview')
  @Can('logistics', 'view')
  async overview(@Query() query: WarehouseScope) {
    const [stock, shipping, riders, returns, channel] = await Promise.all([
      this.warehouses.overview(query.warehouseId),
      this.shipments.overview(query.warehouseId),
      this.riderDesk.riders(query.warehouseId),
      this.returnsOps.list({ warehouseId: query.warehouseId, stage: 'inspect', page: 1, pageSize: 1 } as ReturnsQuery),
      this.fulfilment.overview(query.warehouseId),
    ]);
    return {
      ...stock,
      ...shipping,
      ridersOnline: riders.filter((r) => r.active && r.online).length,
      ridersActive: riders.filter((r) => r.active).length,
      returnsToPickUp: returns.totals.pickup,
      returnsToInspect: returns.totals.inspect,
      ...channel,
    };
  }

  @Get('warehouses')
  @Can('logistics', 'view')
  warehouseList() {
    return this.warehouses.list();
  }

  @Get('brands')
  @Can('logistics', 'view')
  brands() {
    return this.warehouses.brands();
  }

  @Post('warehouses')
  @Can('logistics', 'create')
  createWarehouse(@Body() dto: CreateWarehouseDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.warehouses.create(dto, actorOf(user, req));
  }

  @Get('warehouses/:id/bins')
  @Can('logistics', 'view')
  bins(@Param('id', ParseUUIDPipe) id: string) {
    return this.warehouses.bins(id);
  }

  @Post('warehouses/:id/bins')
  @Can('logistics', 'create')
  generateBins(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GenerateBinsDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.warehouses.generateBins(id, dto, actorOf(user, req));
  }

  /* Inbound */

  @Get('inbound')
  @Can('logistics', 'view')
  inboundList(@Query() query: InboundQuery) {
    return this.inbound.list(query);
  }

  @Get('products')
  @Can('logistics', 'view')
  products(@Query('q') q = '') {
    return this.inbound.products(String(q).slice(0, 80));
  }

  @Post('inbound')
  @Can('logistics', 'create')
  createInbound(@Body() dto: CreateInboundDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.inbound.create(dto, actorOf(user, req));
  }

  @Get('inbound/:id')
  @Can('logistics', 'view')
  inboundDetail(@Param('id', ParseUUIDPipe) id: string) {
    return this.inbound.detail(id);
  }

  @Post('inbound/:id/receive')
  @Can('logistics', 'edit')
  receive(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReceiveDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.inbound.receive(id, dto, actorOf(user, req));
  }

  @Post('inbound/:id/putaway')
  @Can('logistics', 'edit')
  putaway(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PutawayDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.inbound.putaway(id, dto, actorOf(user, req));
  }

  @Post('inbound/:id/cancel')
  @Can('logistics', 'edit')
  cancelInbound(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPickDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.inbound.cancel(id, dto.reason, actorOf(user, req));
  }

  /* Inventory */

  @Get('bin-map')
  @Can('logistics', 'view')
  binMap(@Query() query: WarehouseScope) {
    return this.inventory.binMap(query.warehouseId ?? '');
  }

  @Get('lots')
  @Can('logistics', 'view')
  lots(@Query() query: LotQuery) {
    return this.inventory.lots(query);
  }

  @Get('lots/:id')
  @Can('logistics', 'view')
  lot(@Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.lot(id);
  }

  @Post('lots/:id/hold')
  @Can('logistics', 'edit')
  hold(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HoldDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.inventory.hold(id, dto, actorOf(user, req));
  }

  @Post('lots/:id/move')
  @Can('logistics', 'edit')
  move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveLotDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.inventory.move(id, dto, actorOf(user, req));
  }

  @Get('cycle-counts')
  @Can('logistics', 'view')
  cycleCounts(@Query() query: WarehouseScope) {
    return this.inventory.cycleCounts(query.warehouseId);
  }

  @Post('cycle-counts')
  @Can('logistics', 'edit')
  count(@Body() dto: CycleCountDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.inventory.count(dto, actorOf(user, req));
  }

  @Get('adjustments')
  @Can('logistics', 'view')
  adjustments(@Query() query: AdjustmentQuery) {
    return this.inventory.adjustments(query);
  }

  @Post('adjustments')
  @Can('logistics', 'edit')
  adjust(@Body() dto: CreateAdjustmentDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.inventory.requestAdjustment(dto, actorOf(user, req));
  }

  /* Outbound */

  @Get('outbound/sources')
  @Can('logistics', 'view')
  sources(@Query() query: WarehouseScope) {
    return this.outbound.sources(query.warehouseId ?? '');
  }

  @Get('outbound')
  @Can('logistics', 'view')
  picks(@Query() query: PickQuery) {
    return this.outbound.list(query);
  }

  @Post('outbound')
  @Can('logistics', 'edit')
  createPicks(@Body() dto: CreatePickListsDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.outbound.createPickLists(dto, actorOf(user, req));
  }

  @Get('outbound/:id')
  @Can('logistics', 'view')
  pick(@Param('id', ParseUUIDPipe) id: string) {
    return this.outbound.detail(id);
  }

  @Post('outbound/:id/scan')
  @Can('logistics', 'edit')
  @HttpCode(HttpStatus.OK)
  scan(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ScanDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.outbound.scan(id, dto, actorOf(user, req));
  }

  @Post('outbound/:id/confirm-pick')
  @Can('logistics', 'edit')
  @HttpCode(HttpStatus.OK)
  confirm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmPickDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.outbound.confirmPick(id, dto, actorOf(user, req));
  }

  @Post('outbound/:id/pack')
  @Can('logistics', 'edit')
  pack(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PackDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.outbound.pack(id, dto, actorOf(user, req));
  }

  @Post('outbound/:id/dispatch')
  @Can('logistics', 'edit')
  @HttpCode(HttpStatus.OK)
  dispatch(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DispatchDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.outbound.dispatch(id, dto, actorOf(user, req));
  }

  @Post('outbound/:id/cancel')
  @Can('logistics', 'edit')
  @HttpCode(HttpStatus.OK)
  cancelPick(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelPickDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.outbound.cancel(id, dto, actorOf(user, req));
  }
}
