import { Body, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { sendCsv } from '../../../utils/csv';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { PermissionsService } from '../../../common/admin/permissions.service';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import {
  CreateTicketDto,
  TicketAssignDto,
  TicketEscalateDto,
  CancelPurchaseOrderDto,
  CloseRecallDto,
  CreateRecallDto,
  GenerateInvoicesDto,
  ImportSettlementsDto,
  InvoicePaidDto,
  InvoiceQuery,
  PurchaseOrderQuery,
  RecallQuery,
  ReconciliationQuery,
  ScanAlertQuery,
  ScanAlertUpdateDto,
  ScanMapQuery,
  TicketQuery,
  TicketReplyDto,
  TicketStatusDto,
  VoidInvoiceDto,
} from '../dto/operations.dto';
import { FinanceOpsService } from '../../finance/services/finance-ops.service';
import { PurchaseOrdersService } from '../services/purchase-orders.service';
import { AdminTicketsService } from '../../support/services/tickets.service';
import { TrustOpsService } from '../../trust/services/trust-ops.service';

/** B2B purchase orders (Commerce monitor). */
@AdminController('purchase-orders')
export class PurchaseOrdersController {
  constructor(
    private readonly orders: PurchaseOrdersService,
    private readonly permissions: PermissionsService,
  ) {}

  @Get()
  @Can('orders', 'view')
  async list(
    @Query() query: PurchaseOrderQuery,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv') {
      await this.permissions.assert(user, 'orders:export');
      return sendCsv(res, 'purchase-orders.csv', (await this.orders.list(query)) as string);
    }
    return this.orders.list(query);
  }

  @Get(':id')
  @Can('orders', 'view')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.detail(id);
  }

  @Post(':id/cancel')
  @Can('orders', 'edit')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPurchaseOrderDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.orders.cancel(id, dto, actorOf(user, req));
  }
}

/** Scan map, suspect scans and recalls (Trust and authenticity). */
@AdminController('authenticity')
export class TrustOpsController {
  constructor(private readonly trust: TrustOpsService) {}

  @Get('scan-map')
  @Can('trust', 'view')
  scanMap(@Query() query: ScanMapQuery) {
    return this.trust.scanMap(query);
  }

  @Get('alerts')
  @Can('trust', 'view')
  alerts(@Query() query: ScanAlertQuery) {
    return this.trust.alerts(query);
  }

  @Patch('alerts/:id')
  @Can('trust', 'edit')
  updateAlert(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScanAlertUpdateDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.trust.updateAlert(id, dto, actorOf(user, req));
  }

  @Get('recalls')
  @Can('trust', 'view')
  recalls(@Query() query: RecallQuery) {
    return this.trust.recalls(query);
  }

  @Get('brands/:id/products')
  @Can('trust', 'view')
  brandProducts(@Param('id', ParseUUIDPipe) id: string) {
    return this.trust.brandProducts(id);
  }

  @Post('recalls')
  @Can('trust', 'edit')
  createRecall(@Body() dto: CreateRecallDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.trust.createRecall(dto, actorOf(user, req));
  }

  @Post('recalls/:id/close')
  @Can('trust', 'edit')
  closeRecall(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseRecallDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.trust.closeRecall(id, dto, actorOf(user, req));
  }
}

/** Gateway reconciliation and platform invoices (Finance). */
@AdminController('finance-ops')
export class FinanceOpsController {
  constructor(
    private readonly finance: FinanceOpsService,
    private readonly permissions: PermissionsService,
  ) {}

  @Get('reconciliation')
  @Can('finance', 'view')
  async reconciliation(
    @Query() query: ReconciliationQuery,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv') {
      await this.permissions.assert(user, 'finance:export');
      return sendCsv(
        res,
        'gateway-reconciliation.csv',
        (await this.finance.reconciliation(query)) as string,
      );
    }
    return this.finance.reconciliation(query);
  }

  @Post('settlements')
  @Can('finance', 'edit')
  importSettlements(
    @Body() dto: ImportSettlementsDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.finance.importSettlements(dto, actorOf(user, req));
  }

  @Get('invoices')
  @Can('finance', 'view')
  async invoices(
    @Query() query: InvoiceQuery,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv') {
      await this.permissions.assert(user, 'finance:export');
      return sendCsv(res, 'platform-invoices.csv', (await this.finance.invoices(query)) as string);
    }
    return this.finance.invoices(query);
  }

  @Post('invoices/generate')
  @Can('finance', 'edit')
  generate(@Body() dto: GenerateInvoicesDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.finance.generate(dto, actorOf(user, req));
  }

  @Post('invoices/:id/paid')
  @Can('finance', 'edit')
  paid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InvoicePaidDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.finance.markPaid(id, dto, actorOf(user, req));
  }

  @Post('invoices/:id/void')
  @Can('finance', 'edit')
  voidInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidInvoiceDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.finance.void(id, dto, actorOf(user, req));
  }
}

/** All support tickets (Support and disputes). */
@AdminController('tickets')
export class AdminTicketsController {
  constructor(private readonly tickets: AdminTicketsService) {}

  @Get()
  @Can('customers', 'view')
  list(@Query() query: TicketQuery, @CurrentUser() user: AuthUser) {
    return this.tickets.list(query, user.id);
  }

  @Get('agents')
  @Can('customers', 'view')
  agents() {
    return this.tickets.agents();
  }

  @Post()
  @Can('customers', 'edit')
  create(@Body() dto: CreateTicketDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.tickets.createForCustomer(dto, actorOf(user, req));
  }

  @Post(':id/assign')
  @Can('customers', 'edit')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketAssignDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.tickets.assign(id, dto, actorOf(user, req));
  }

  @Post(':id/escalate')
  @Can('customers', 'edit')
  escalate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketEscalateDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.tickets.escalate(id, dto, actorOf(user, req));
  }

  @Get(':id')
  @Can('customers', 'view')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.tickets.detail(id);
  }

  @Post(':id/reply')
  @Can('customers', 'edit')
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketReplyDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.tickets.reply(id, dto, actorOf(user, req));
  }

  @Post(':id/status')
  @Can('customers', 'edit')
  status(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketStatusDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.tickets.setStatus(id, dto, actorOf(user, req));
  }
}
