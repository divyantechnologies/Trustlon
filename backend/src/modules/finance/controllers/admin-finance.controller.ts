import { Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { sendCsv } from '../../../utils/csv';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { PermissionsService } from '../../../common/admin/permissions.service';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import { GstReportQuery, LedgerQuery } from '../dto/admin-finance.dto';
import { AdminFinanceService } from '../services/admin-finance.service';

/** Finance & Settlements (SRS Module 3, 3.8). */
@AdminController('finance')
export class AdminFinanceController {
  constructor(
    private readonly finance: AdminFinanceService,
    private readonly permissions: PermissionsService,
  ) {}

  private async csv(user: AuthUser, name: string, body: Promise<unknown>, res: Response) {
    await this.permissions.assert(user, 'finance:export');
    return sendCsv(res, name, (await body) as string);
  }

  @Get('ledger')
  @Can('finance', 'view')
  async ledger(
    @Query() query: LedgerQuery,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv')
      return this.csv(user, 'split-payment-ledger.csv', this.finance.ledger(query), res);
    return this.finance.ledger(query);
  }

  @Get('payouts')
  @Can('finance', 'view')
  payouts(@Query() query: LedgerQuery) {
    return this.finance.payouts(query);
  }

  @Get('cod')
  @Can('finance', 'view')
  async cod(
    @Query() query: LedgerQuery,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv')
      return this.csv(user, 'cod-reconciliation.csv', this.finance.cod(query), res);
    return this.finance.cod(query);
  }

  @Get('gst')
  @Can('finance', 'view')
  async gst(
    @Query() query: GstReportQuery,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv')
      return this.csv(
        user,
        `gst-sales-${query.month ?? 'this-month'}.csv`,
        this.finance.gst(query),
        res,
      );
    return this.finance.gst(query);
  }
}
