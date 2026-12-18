import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ReturnsModule } from '../orders/returns/returns.module';
import { WalletModule } from '../users/wallet/wallet.module';
import { AdminCatalogController } from './catalog/catalog.controller';
import { AdminCatalogService } from './catalog/catalog.service';
import { AdminContentController } from './content/content.controller';
import { AdminContentService } from './content/content.service';
import { AdminCustomersController } from './customers/customers.controller';
import { AdminCustomersService } from './customers/customers.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { AdminFinanceController } from './finance/finance.controller';
import { AdminFinanceService } from './finance/finance.service';
import {
  AdminTicketsController,
  FinanceOpsController,
  PurchaseOrdersController,
  TrustOpsController,
} from './operations/operations.controller';
import { FinanceOpsService } from './operations/finance-ops.service';
import { PurchaseOrdersService } from './operations/purchase-orders.service';
import { AdminTicketsService } from './operations/tickets.service';
import { TrustOpsService } from './operations/trust-ops.service';
import {
  CounterfeitController,
  CounterfeitReportController,
  CsatFeedbackController,
  FinanceDeskController,
  SupportOpsController,
} from './support-ops/support-ops.controller';
import { CallsCsatService } from './support-ops/calls-csat.service';
import { CodBankService } from './support-ops/cod-bank.service';
import { FinanceAutomationService } from './support-ops/automation.service';
import { CounterfeitService } from './support-ops/counterfeit.service';
import { WriteOffsService } from './support-ops/writeoffs.service';
import { JournalsService } from './support-ops/journals.service';
import { PayoutsService } from './support-ops/payouts.service';
import { ReassignmentService } from './support-ops/reassignment.service';
import { SupportToolsService } from './support-ops/tools.service';
import { SupportOpsService } from './support-ops/support-ops.service';
import { AdminOrdersController } from './orders/orders.controller';
import { AdminOrdersService } from './orders/orders.service';
import {
  AccessController,
  ApprovalsController,
  GovernanceController,
  OrganizationsController,
} from './platform/platform.controller';
import { AccessService } from './platform/access.service';
import { ApprovalsService } from './platform/approvals.service';
import { GovernanceService } from './platform/governance.service';
import { OrganizationsService } from './platform/organizations.service';
import { AdminProductsController } from './products/products.controller';
import { AdminCatalogBulkService } from './products/bulk.service';
import { AdminProductsService } from './products/products.service';
import { AdminReturnsController } from './returns/returns.controller';
import { AdminReturnsService } from './returns/returns.service';
import { AdminSettingsController } from './settings/settings.controller';
import { AdminStaffController } from './staff/staff.controller';
import { AdminStaffService } from './staff/staff.service';
import { AdminTrustController, ReportsController } from './trust/trust.controller';
import { AdminTrustService } from './trust/trust.service';
import { AdminVendorsController } from './vendors/vendors.controller';
import { AdminVendorsService } from './vendors/vendors.service';

/**
 * The admin panel API (spec section 5): every route needs a staff session that passed
 * two-factor sign-in, a permission from the role matrix, and writes the audit log.
 */
@Module({
  imports: [AuthModule, WalletModule, ReturnsModule],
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
  ],
})
export class AdminModule {}
