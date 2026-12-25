import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import { CodService } from '../services/cod.service';
import {
  BadgeLookupQuery,
  BadgeQuery,
  CodQuery,
  CreateFulfilmentDto,
  FulfilmentQuery,
  FulfilmentReasonDto,
  ImportFulfilmentDto,
  ProductCodesDto,
  ProductSearchQuery,
  RemitDto,
  SkuSettingsDto,
  StockProductsQuery,
} from '../dto/fulfilment.dto';
import { FulfilmentService } from '../services/fulfilment.service';
import { SEARCH_FIELDS, SearchField } from '../helpers/product-search';
import { StockInsightsService } from '../services/stock-insights.service';

/**
 * Warehouse and Logistics, part 3: inventory by product, store stock sync, fulfilment badges,
 * Fulfilled by Trustlon channel orders and cash on delivery.
 */
@AdminController('logistics')
export class FulfilmentController {
  constructor(
    private readonly insights: StockInsightsService,
    private readonly fulfilment: FulfilmentService,
    private readonly cod: CodService,
  ) {}

  /* Inventory by product and store stock */

  @Get('stock/products')
  @Can('logistics', 'view')
  products(@Query() query: StockProductsQuery) {
    return this.insights.products(query);
  }

  /** Product lookup by title, ID, brand, SKU or TUIN. */
  @Get('products/search')
  @Can('logistics', 'view')
  search(@Query() query: ProductSearchQuery) {
    return this.insights.search(query);
  }

  @Patch('stock/products/:productId/codes')
  @Can('logistics', 'edit')
  codes(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: ProductCodesDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.insights.saveCodes(productId, dto, actorOf(user, req));
  }

  @Get('stock/products/:productId')
  @Can('logistics', 'view')
  product(@Param('productId', ParseUUIDPipe) productId: string) {
    return this.insights.product(productId);
  }

  @Patch('stock/products/:productId/sync')
  @Can('logistics', 'edit')
  sku(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: SkuSettingsDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.insights.saveSku(productId, dto, actorOf(user, req));
  }

  @Post('stock/refresh')
  @Can('logistics', 'edit')
  @HttpCode(HttpStatus.OK)
  refresh(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.insights.refreshAll(actorOf(user, req));
  }

  /* Fulfilment badges */

  @Get('badges')
  @Can('logistics', 'view')
  badges(@Query() query: BadgeQuery) {
    return this.insights.badges(query);
  }

  /* Fulfilled by Trustlon (multi-channel) orders */

  @Get('fulfilment')
  @Can('logistics', 'view')
  orders(@Query() query: FulfilmentQuery) {
    return this.fulfilment.list(query);
  }

  @Get('fulfilment/catalogue')
  @Can('logistics', 'view')
  catalogue(
    @Query('organizationId', ParseUUIDPipe) organizationId: string,
    @Query('q') q = '',
    @Query('by') by = 'all',
  ) {
    const field = (SEARCH_FIELDS as readonly string[]).includes(String(by)) ? (by as SearchField) : 'all';
    return this.fulfilment.catalogue(organizationId, String(q).slice(0, 80), field);
  }

  @Post('fulfilment')
  @Can('logistics', 'create')
  create(@Body() dto: CreateFulfilmentDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.fulfilment.create(dto, actorOf(user, req));
  }

  @Post('fulfilment/import')
  @Can('logistics', 'create')
  @HttpCode(HttpStatus.OK)
  import(@Body() dto: ImportFulfilmentDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.fulfilment.importCsv(dto, actorOf(user, req));
  }

  @Get('fulfilment/:id')
  @Can('logistics', 'view')
  order(@Param('id', ParseUUIDPipe) id: string) {
    return this.fulfilment.detail(id);
  }

  @Post('fulfilment/:id/retry')
  @Can('logistics', 'edit')
  @HttpCode(HttpStatus.OK)
  retry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.fulfilment.retry(id, actorOf(user, req));
  }

  @Post('fulfilment/:id/hold')
  @Can('logistics', 'edit')
  @HttpCode(HttpStatus.OK)
  hold(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FulfilmentReasonDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.fulfilment.hold(id, dto.reason, actorOf(user, req));
  }

  @Post('fulfilment/:id/cancel')
  @Can('logistics', 'edit')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FulfilmentReasonDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.fulfilment.cancel(id, dto.reason, actorOf(user, req));
  }

  /* Cash on delivery */

  @Get('cod')
  @Can('shipments', 'view')
  codList(@Query() query: CodQuery) {
    return this.cod.list(query);
  }

  @Post('cod/remit')
  @Can('shipments', 'edit')
  @HttpCode(HttpStatus.OK)
  remit(@Body() dto: RemitDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.cod.remit(dto, actorOf(user, req));
  }
}

/** Active fulfilment badges for product pages and lists in the storefront. */
@Controller('fulfilment-badges')
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class FulfilmentBadgesController {
  constructor(private readonly insights: StockInsightsService) {}

  @Get()
  list(@Query() query: BadgeLookupQuery) {
    return this.insights.activeBadges(query.productIds);
  }
}
