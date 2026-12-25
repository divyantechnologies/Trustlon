import { Get, Query } from '@nestjs/common';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { DateRangeQuery } from '../../../common/dto/admin-shared.dto';
import { DashboardService } from '../services/dashboard.service';

@AdminController('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  @Can('dashboard', 'view')
  summary(@Query() query: DateRangeQuery) {
    return this.dashboard.summary(query);
  }
}
