import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../../infrastructure/notifications/notifications.module';
import { ReturnsModule } from '../orders/returns.module';
import { WalletModule } from '../users/wallet.module';
import { AdminCatalogController } from '../catalog/controllers/admin-catalog.controller';
import { AdminCatalogService } from '../catalog/services/admin-catalog.service';
import { AdminContentController } from '../site/controllers/admin-content.controller';
import { AdminContentService } from '../site/services/admin-content.service';
import { AdminCustomersController } from '../users/controllers/admin-customers.controller';
import { AdminCustomersService } from '../users/services/admin-customers.service';
import { DashboardController } from '../platform/controllers/admin-dashboard.controller';
import { DashboardService } from '../platform/services/dashboard.service';
import { AdminFinanceController } from '../finance/controllers/admin-finance.controller';
import { AdminFinanceService } from '../finance/services/admin-finance.service';
import {
  AdminTicketsController,
  FinanceOpsController,
  PurchaseOrdersController,
  TrustOpsController,
} from '../platform/controllers/admin-operations.controller';
import { FinanceOpsService } from '../finance/services/finance-ops.service';
import { PurchaseOrdersService } from '../platform/services/purchase-orders.service';
import { AdminTicketsService } from '../support/services/tickets.service';
import { TrustOpsService } from '../trust/services/trust-ops.service';
import {
  CounterfeitController,
  CounterfeitReportController,
  CsatFeedbackController,
  FinanceDeskController,
  SupportOpsController,
} from '../support/controllers/admin-support-ops.controller';
import { CallsCsatService } from '../support/services/calls-csat.service';
import { CodBankService } from '../finance/services/cod-bank.service';
import { FinanceAutomationService } from '../support/services/automation.service';
import { CounterfeitService } from '../trust/services/counterfeit.service';
import { WriteOffsService } from '../finance/services/writeoffs.service';
import { JournalsService } from '../finance/services/journals.service';
import { PayoutsService } from '../finance/services/payouts.service';
import { ReassignmentService } from '../orders/services/reassignment.service';
import { SupportToolsService } from '../support/services/tools.service';
import { SupportOpsService } from '../support/services/support-ops.service';
import { LogisticsController } from '../logistics/controllers/logistics.controller';
import { CodService } from '../logistics/services/cod.service';
import { SelfShipAdminController, SellerSelfShipController } from '../logistics/controllers/self-ship.controller';
import { SelfShipService } from '../logistics/services/self-ship.service';
import { OrdersModule } from '../orders/orders.module';
import { FulfilmentBadgesController, FulfilmentController } from '../logistics/controllers/fulfilment.controller';
import { FulfilmentEngineService } from '../logistics/services/fulfilment-engine.service';
import { FulfilmentService } from '../logistics/services/fulfilment.service';
import { StockInsightsService } from '../logistics/services/stock-insights.service';
import { CouriersService } from '../logistics/services/couriers.service';
import { DispatchService } from '../logistics/services/dispatch.service';
import { ReturnsOpsService } from '../logistics/services/returns-ops.service';
import { ShipmentsService } from '../logistics/services/shipments.service';
import { CourierWebhookController, ShippingController } from '../logistics/controllers/shipping.controller';
import { InboundService } from '../logistics/services/inbound.service';
import { InventoryService } from '../logistics/services/inventory.service';
import { OutboundService } from '../logistics/services/outbound.service';
import { WarehousesService } from '../logistics/services/warehouses.service';
import { AdminOrdersController } from '../orders/controllers/admin-orders.controller';
import { AdminOrdersService } from '../orders/services/admin-orders.service';
import {
  AccessController,
  ApprovalsController,
  GovernanceController,
  OrganizationsController,
} from '../platform/controllers/admin-platform.controller';
import { AccessService } from '../platform/services/access.service';
import { ApprovalsService } from '../platform/services/approvals.service';
import { GovernanceService } from '../platform/services/governance.service';
import { OrganizationsService } from '../platform/services/organizations.service';
import { AdminProductsController } from '../catalog/controllers/admin-products.controller';
import { AdminCatalogBulkService } from '../catalog/services/admin-products-bulk.service';
import { AdminProductsService } from '../catalog/services/admin-products.service';
import { AdminReturnsController } from '../orders/controllers/admin-returns.controller';
import { AdminReturnsService } from '../orders/services/admin-returns.service';
import { AdminSettingsController } from '../platform/controllers/admin-settings.controller';
import { AdminStaffController } from '../platform/controllers/admin-staff.controller';
import { AdminStaffService } from '../platform/services/staff.service';
import { AdminTrustController, ReportsController } from '../trust/controllers/admin-trust.controller';
import { AdminTrustService } from '../trust/services/admin-trust.service';
import { AdminVendorsController } from '../vendors/controllers/admin-vendors.controller';
import { AdminVendorsService } from '../vendors/services/admin-vendors.service';

/**
 * The admin panel API (spec section 5): every route needs a staff session that passed
 * two-factor sign-in, a permission from the role matrix, and writes the audit log.
 */
@Module({
  imports: [AuthModule, WalletModule, ReturnsModule, NotificationsModule, OrdersModule],
  controllers: [
    DashboardController,
    AdminVendorsController,
    AdminCatalogController,
    AdminProductsController,
    AdminOrdersController,
    AdminCustomersController,
    AdminContentController,
    AdminTrustController,
    ReportsController,
    AdminSettingsController,
    AdminStaffController,
    AdminFinanceController,
    AdminReturnsController,
    OrganizationsController,
    ApprovalsController,
    AccessController,
    GovernanceController,
    PurchaseOrdersController,
    TrustOpsController,
    FinanceOpsController,
    AdminTicketsController,
    SupportOpsController,
    FinanceDeskController,
    CsatFeedbackController,
    CounterfeitController,
    CounterfeitReportController,
    LogisticsController,
    ShippingController,
    CourierWebhookController,
    FulfilmentController,
    FulfilmentBadgesController,
    SelfShipAdminController,
    SellerSelfShipController,
  ],
  providers: [
    DashboardService,
    AdminVendorsService,
    AdminCatalogService,
    AdminProductsService,
    AdminOrdersService,
    AdminCustomersService,
    AdminContentService,
    AdminTrustService,
    AdminStaffService,
    AdminFinanceService,
    AdminReturnsService,
    AdminCatalogBulkService,
    ApprovalsService,
    OrganizationsService,
    AccessService,
    GovernanceService,
    PurchaseOrdersService,
    TrustOpsService,
    FinanceOpsService,
    AdminTicketsService,
    SupportOpsService,
    ReassignmentService,
    SupportToolsService,
    PayoutsService,
    JournalsService,
    CallsCsatService,
    CodBankService,
    CounterfeitService,
    WriteOffsService,
    FinanceAutomationService,
    WarehousesService,
    InboundService,
    InventoryService,
    OutboundService,
    ShipmentsService,
    CouriersService,
    DispatchService,
    ReturnsOpsService,
    FulfilmentEngineService,
    StockInsightsService,
    FulfilmentService,
    CodService,
    SelfShipService,
  ],
})
export class AdminModule {}
