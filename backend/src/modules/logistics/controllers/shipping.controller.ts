import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  RawBodyRequest,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import { CouriersService } from '../services/couriers.service';
import { DispatchService, UploadedPhoto } from '../services/dispatch.service';
import { ReturnsOpsService } from '../services/returns-ops.service';
import {
  AssignDto,
  CourierDto,
  CreateManifestDto,
  DeliverDto,
  HandoverDto,
  InspectDto,
  LocationDto,
  ManifestQuery,
  PickupScanDto,
  PincodeQuery,
  PincodesUploadDto,
  QuoteQuery,
  RatesDto,
  ReasonDto,
  ReattemptDto,
  ReturnsQuery,
  ReversePickupDto,
  RiderDto,
  RiderStatusDto,
  ShipmentEventDto,
  ShipmentQuery,
  WarehouseQuery,
} from '../dto/shipping.dto';
import { ShipmentsService } from '../services/shipments.service';

/**
 * Warehouse and Logistics, part 2 (SRS Module 5): shipments and manifests, hyperlocal dispatch,
 * courier partners, returns, and the rider app. Same /admin/logistics prefix as the first part.
 */
@AdminController('logistics')
export class ShippingController {
  constructor(
    private readonly shipments: ShipmentsService,
    private readonly couriers: CouriersService,
    private readonly dispatch: DispatchService,
    private readonly returnsOps: ReturnsOpsService,
  ) {}

  /* Shipments */

  @Get('shipments')
  @Can('shipments', 'view')
  shipmentList(@Query() query: ShipmentQuery) {
    return this.shipments.list(query);
  }

  @Get('shipments/:id')
  @Can('shipments', 'view')
  shipment(@Param('id', ParseUUIDPipe) id: string) {
    return this.shipments.detail(id);
  }

  @Get('shipments/:id/pod')
  @Can('shipments', 'view')
  async pod(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const file = await this.shipments.pod(id);
    res.set({ 'Content-Type': file.contentType, 'Cache-Control': 'private, max-age=3600' });
    return new StreamableFile(file.content);
  }

  @Post('shipments/:id/events')
  @Can('shipments', 'edit')
  event(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShipmentEventDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.shipments.addEvent(id, dto, actorOf(user, req));
  }

  @Post('shipments/:id/reattempt')
  @Can('shipments', 'edit')
  reattempt(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReattemptDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.shipments.reattempt(id, dto, actorOf(user, req));
  }

  @Post('shipments/:id/rto')
  @Can('shipments', 'edit')
  rto(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.shipments.rto(id, dto.reason, actorOf(user, req));
  }

  @Post('shipments/:id/cancel')
  @Can('shipments', 'edit')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.shipments.cancel(id, dto.reason, actorOf(user, req));
  }

  @Post('shipments/:id/eway-close')
  @Can('shipments', 'edit')
  @HttpCode(HttpStatus.OK)
  ewayClose(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.shipments.closeEway(id, actorOf(user, req));
  }

  /* Pickup manifests */

  @Get('manifests')
  @Can('shipments', 'view')
  manifests(@Query() query: ManifestQuery) {
    return this.shipments.manifests(query);
  }

  @Post('manifests')
  @Can('shipments', 'create')
  createManifest(@Body() dto: CreateManifestDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.shipments.createManifest(dto, actorOf(user, req));
  }

  @Get('manifests/:id')
  @Can('shipments', 'view')
  manifest(@Param('id', ParseUUIDPipe) id: string) {
    return this.shipments.manifest(id);
  }

  @Post('manifests/:id/handover')
  @Can('shipments', 'edit')
  @HttpCode(HttpStatus.OK)
  handover(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HandoverDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.shipments.handover(id, dto, actorOf(user, req));
  }

  @Post('manifests/:id/remove/:shipmentId')
  @Can('shipments', 'edit')
  @HttpCode(HttpStatus.OK)
  removeFromManifest(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.shipments.removeFromManifest(id, shipmentId, actorOf(user, req));
  }

  /* Hyperlocal dispatch */

  @Get('dispatch/board')
  @Can('shipments', 'view')
  board(@Query() query: WarehouseQuery) {
    return this.dispatch.board(query.warehouseId);
  }

  @Get('dispatch/map')
  @Can('shipments', 'view')
  map(@Query() query: WarehouseQuery) {
    return this.dispatch.map(query.warehouseId);
  }

  @Post('dispatch/assign')
  @Can('shipments', 'edit')
  @HttpCode(HttpStatus.OK)
  assign(@Body() dto: AssignDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.dispatch.assign(dto, actorOf(user, req));
  }

  @Post('dispatch/unassign/:shipmentId')
  @Can('shipments', 'edit')
  @HttpCode(HttpStatus.OK)
  unassign(
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.dispatch.unassign(shipmentId, actorOf(user, req));
  }

  @Get('riders')
  @Can('shipments', 'view')
  riders(@Query() query: WarehouseQuery) {
    return this.dispatch.riders(query.warehouseId);
  }

  @Post('riders')
  @Can('shipments', 'create')
  createRider(@Body() dto: RiderDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.dispatch.createRider(dto, actorOf(user, req));
  }

  @Patch('riders/:id')
  @Can('shipments', 'edit')
  updateRider(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RiderDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.dispatch.updateRider(id, dto, actorOf(user, req));
  }

  /* Courier partners. The quote is open to anyone booking a shipment. */

  @Get('couriers/quote')
  @Can('logistics', 'view')
  quote(@Query() query: QuoteQuery) {
    return this.couriers.quote(query);
  }

  @Get('couriers')
  @Can('couriers', 'view')
  courierList() {
    return this.couriers.list();
  }

  @Post('couriers')
  @Can('couriers', 'create')
  createCourier(@Body() dto: CourierDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.couriers.create(dto, actorOf(user, req));
  }

  @Get('couriers/:id')
  @Can('couriers', 'view')
  courier(@Param('id', ParseUUIDPipe) id: string) {
    return this.couriers.detail(id);
  }

  @Patch('couriers/:id')
  @Can('couriers', 'edit')
  updateCourier(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CourierDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.couriers.update(id, dto, actorOf(user, req));
  }

  @Put('couriers/:id/rates')
  @Can('couriers', 'edit')
  rates(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RatesDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.couriers.saveRates(id, dto, actorOf(user, req));
  }

  @Get('couriers/:id/pincodes')
  @Can('couriers', 'view')
  pincodes(@Param('id', ParseUUIDPipe) id: string, @Query() query: PincodeQuery) {
    return this.couriers.pincodes(id, query);
  }

  @Post('couriers/:id/pincodes')
  @Can('couriers', 'edit')
  @HttpCode(HttpStatus.OK)
  uploadPincodes(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PincodesUploadDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.couriers.uploadPincodes(id, dto, actorOf(user, req));
  }

  @Post('couriers/:id/webhook-secret')
  @Can('couriers', 'edit')
  @HttpCode(HttpStatus.OK)
  secret(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.shipments.rotateSecret(id, actorOf(user, req));
  }

  /* Returns (reverse logistics) */

  @Get('returns')
  @Can('logistics', 'view')
  returns(@Query() query: ReturnsQuery) {
    return this.returnsOps.list(query);
  }

  @Get('returns/:id')
  @Can('logistics', 'view')
  returnDetail(@Param('id', ParseUUIDPipe) id: string) {
    return this.returnsOps.detail(id);
  }

  @Post('returns/:id/pickup')
  @Can('logistics', 'edit')
  pickup(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReversePickupDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.returnsOps.schedulePickup(id, dto, actorOf(user, req));
  }

  @Post('returns/:id/inspect')
  @Can('logistics', 'edit')
  inspect(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InspectDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.returnsOps.inspect(id, dto, actorOf(user, req));
  }

  /* Rider app: a rider's own trips */

  @Get('trips/me')
  @Can('trips', 'view')
  myTrips(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.dispatch.myTrips(actorOf(user, req));
  }

  @Post('trips/me/status')
  @Can('trips', 'edit')
  @HttpCode(HttpStatus.OK)
  status(@Body() dto: RiderStatusDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.dispatch.setStatus(actorOf(user, req), dto);
  }

  @Post('trips/me/location')
  @Can('trips', 'edit')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  location(@Body() dto: LocationDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.dispatch.ping(actorOf(user, req), dto);
  }

  @Post('trips/:id/pickup')
  @Can('trips', 'edit')
  @HttpCode(HttpStatus.OK)
  tripPickup(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PickupScanDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.dispatch.pickup(actorOf(user, req), id, dto.code);
  }

  @Post('trips/:id/deliver')
  @Can('trips', 'edit')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  deliver(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeliverDto,
    @UploadedFile() photo: UploadedPhoto | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.dispatch.deliver(actorOf(user, req), id, dto, photo);
  }

  @Post('trips/:id/fail')
  @Can('trips', 'edit')
  @HttpCode(HttpStatus.OK)
  fail(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.dispatch.fail(actorOf(user, req), id, dto.reason);
  }
}

/** Courier tracking webhooks. Each courier signs its body with its own secret. */
@Controller('webhooks/couriers')
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class CourierWebhookController {
  constructor(private readonly shipments: ShipmentsService) {}

  @Post(':code')
  @HttpCode(HttpStatus.OK)
  receive(
    @Param('code') code: string,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-trustlon-signature') signature?: string,
  ) {
    return this.shipments.ingest(code.slice(0, 20), req.rawBody, signature ?? '');
  }
}
