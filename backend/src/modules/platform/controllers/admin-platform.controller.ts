import {
  Body,
  Delete,
  Get,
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
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { sendCsv } from '../../../utils/csv';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { normaliseIp } from '../../../common/admin/ip-allowlist';
import { PermissionsService } from '../../../common/admin/permissions.service';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import { AccessService } from '../services/access.service';
import { ApprovalsService } from '../services/approvals.service';
import {
  AcknowledgeDto,
  AnalyticsQuery,
  ApplicationDecisionDto,
  ApprovalDecisionDto,
  ApprovalListQuery,
  ApprovalPolicyDto,
  ComplianceRuleDto,
  CreateDataRequestDto,
  CreateOrganizationDto,
  DataRequestQuery,
  GrantsDto,
  GrievanceQuery,
  LabelVendorDto,
  OrgDocumentDto,
  OrgListQuery,
  OrgStatusDto,
  PlanDto,
  ResolveDataRequestDto,
  ReverificationQuery,
  RevokeKeyDto,
  RoleDto,
  SlaQuery,
  UpdateOrganizationDto,
} from '../dto/platform.dto';
import { GovernanceService } from '../services/governance.service';
import { OrganizationsService } from '../services/organizations.service';

/** Organizations: brands, partners, applications, re-verification (panel design page 3). */
@AdminController('organizations')
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @Get()
  @Can('vendors', 'view')
  list(@Query() query: OrgListQuery) {
    return this.orgs.list(query);
  }

  @Get('reverification')
  @Can('vendors', 'view')
  reverification(@Query() query: ReverificationQuery) {
    return this.orgs.reverification(query.days);
  }

  @Get('lookup')
  @Can('vendors', 'view')
  lookup(@Query('trustlonId') trustlonId: string) {
    return this.orgs.lookup(trustlonId);
  }

  @Get('signing-keys')
  @Can('trust', 'view')
  keys() {
    return this.orgs.keys();
  }

  @Get(':id')
  @Can('vendors', 'view')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.orgs.detail(id);
  }

  @Post()
  @Can('vendors', 'create')
  create(@Body() dto: CreateOrganizationDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.orgs.create(dto, actorOf(user, req));
  }

  @Patch(':id')
  @Can('vendors', 'edit')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrganizationDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.orgs.update(id, dto, actorOf(user, req));
  }

  @Post(':id/application')
  @Can('vendors', 'approve')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApplicationDecisionDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.orgs.decide(id, dto, actorOf(user, req));
  }

  @Post(':id/status')
  @Can('vendors', 'edit')
  status(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrgStatusDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.orgs.setStatus(id, dto, actorOf(user, req));
  }

  @Post(':id/documents')
  @Can('vendors', 'edit')
  addDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrgDocumentDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.orgs.addDocument(id, dto, actorOf(user, req));
  }

  @Delete(':id/documents/:documentId')
  @Can('vendors', 'edit')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    await this.orgs.removeDocument(id, documentId, actorOf(user, req));
  }

  @Post(':id/signing-keys')
  @Can('trust', 'edit')
  addKey(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.orgs.addKey(id, actorOf(user, req));
  }

  @Post(':id/signing-keys/:keyId/revoke')
  @Can('trust', 'edit')
  revokeKey(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('keyId', ParseUUIDPipe) keyId: string,
    @Body() dto: RevokeKeyDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.orgs.revokeKey(id, keyId, dto.reason, actorOf(user, req));
  }
}

/** Maker-checker approvals and their policies (panel design page 9). */
@AdminController('approvals')
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  @Can('dashboard', 'view')
  list(@Query() query: ApprovalListQuery) {
    return this.approvals.list(query.status, query.page, query.pageSize);
  }

  @Get('policies')
  @Can('settings', 'view')
  policies() {
    return this.approvals.policies();
  }

  @Patch('policies/:id')
  @Can('settings', 'edit')
  updatePolicy(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovalPolicyDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.approvals.updatePolicy(id, dto, actorOf(user, req));
  }

  /** Who may decide is checked against the policy's checker role, not a module permission. */
  @Post(':id/decide')
  @Can('dashboard', 'view')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovalDecisionDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.approvals.decide(id, dto.approve, dto.note, actorOf(user, req));
  }
}

/** Platform roles and staff grants (Settings › Staff and Permission matrix). */
@AdminController('access')
export class AccessController {
  constructor(private readonly access: AccessService) {}

  @Get('roles')
  @Can('staff', 'view')
  roles() {
    return this.access.roles();
  }

  @Post('roles')
  @Can('staff', 'create')
  createRole(@Body() dto: RoleDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.access.createRole(dto, actorOf(user, req));
  }

  @Put('roles/:id')
  @Can('staff', 'edit')
  updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RoleDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.access.updateRole(id, dto, actorOf(user, req));
  }

  @Delete('roles/:id')
  @Can('staff', 'delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRole(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    await this.access.deleteRole(id, actorOf(user, req));
  }

  /** The address the API sees for this browser, so an allowlist can include it. */
  @Get('my-ip')
  @Can('settings', 'view')
  myIp(@Req() req: Request) {
    return { ip: normaliseIp(req.ip) };
  }

  @Get('grants')
  @Can('staff', 'view')
  grants() {
    return this.access.staffGrants();
  }

  @Put('grants/:userId')
  @Can('staff', 'edit')
  setGrants(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: GrantsDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.access.setGrants(userId, dto, actorOf(user, req));
  }
}

/** Catalog compliance, SLA breaches, grievances, DPDP, plans, label vendors, analytics. */
@AdminController('governance')
export class GovernanceController {
  constructor(
    private readonly governance: GovernanceService,
    private readonly permissions: PermissionsService,
  ) {}

  @Get('compliance-rules')
  @Can('catalog', 'view')
  rules() {
    return this.governance.rules();
  }

  @Post('compliance-rules')
  @Can('catalog', 'edit')
  saveRule(@Body() dto: ComplianceRuleDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.governance.saveRule(dto, actorOf(user, req));
  }

  @Delete('compliance-rules/:id')
  @Can('catalog', 'delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteRule(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    await this.governance.deleteRule(id, actorOf(user, req));
  }

  @Get('sla')
  @Can('orders', 'view')
  sla(@Query() query: SlaQuery) {
    return this.governance.sla(query);
  }

  @Get('grievances')
  @Can('compliance', 'view')
  grievances(@Query() query: GrievanceQuery) {
    return this.governance.grievances(query);
  }

  @Post('grievances/:ticketId/acknowledge')
  @Can('compliance', 'edit')
  acknowledge(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() dto: AcknowledgeDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.governance.acknowledge(ticketId, dto, actorOf(user, req));
  }

  @Get('data-requests')
  @Can('compliance', 'view')
  dataRequests(@Query() query: DataRequestQuery) {
    return this.governance.dataRequests(query);
  }

  @Post('data-requests')
  @Can('compliance', 'edit')
  createDataRequest(
    @Body() dto: CreateDataRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.governance.createDataRequest(dto, actorOf(user, req));
  }

  @Post('data-requests/:id/resolve')
  @Can('compliance', 'edit')
  resolveDataRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDataRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.governance.resolveDataRequest(id, dto, actorOf(user, req));
  }

  @Get('plans')
  @Can('billing', 'view')
  plans() {
    return this.governance.plans();
  }

  @Post('plans')
  @Can('billing', 'create')
  createPlan(@Body() dto: PlanDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.governance.savePlan(null, dto, actorOf(user, req));
  }

  @Put('plans/:id')
  @Can('billing', 'edit')
  updatePlan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PlanDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.governance.savePlan(id, dto, actorOf(user, req));
  }

  @Get('label-vendors')
  @Can('trust', 'view')
  labelVendors() {
    return this.governance.labelVendors();
  }

  @Post('label-vendors')
  @Can('trust', 'edit')
  createLabelVendor(
    @Body() dto: LabelVendorDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.governance.saveLabelVendor(null, dto, actorOf(user, req));
  }

  @Put('label-vendors/:id')
  @Can('trust', 'edit')
  updateLabelVendor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LabelVendorDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.governance.saveLabelVendor(id, dto, actorOf(user, req));
  }

  @Get('analytics')
  @Can('dashboard', 'view')
  async analytics(
    @Query() query: AnalyticsQuery,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (query.format === 'csv') {
      await this.permissions.assert(user, 'finance:export');
      return sendCsv(
        res,
        'gmv-and-take-rate.csv',
        (await this.governance.analytics(query)) as string,
      );
    }
    return this.governance.analytics(query);
  }
}
