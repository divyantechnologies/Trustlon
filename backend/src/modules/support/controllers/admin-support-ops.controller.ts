import {
  BadRequestException,
  Body,
  Controller,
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
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { actorOf } from '../../../common/admin/audit.service';
import { AdminController, Can } from '../../../common/decorators/admin.decorators';
import { AuthUser } from '../../../common/auth/auth-user';
import { CurrentUser } from '../../../common/decorators/auth.decorators';
import { OptionalJwtAuthGuard } from '../../../common/guards/optional-jwt-auth.guard';
import {
  BankLineQuery,
  CallQuery,
  CancelPayoutRunDto,
  CannedReplyDto,
  ChargebackQuery,
  CreateChargebackDto,
  CodOutstandingQuery,
  CounterfeitDecideDto,
  CounterfeitNoteDto,
  CounterfeitQuery,
  CounterfeitRouteDto,
  CreateCounterfeitCaseDto,
  CreateWriteOffDto,
  PublicCounterfeitReportDto,
  CodRemittanceQuery,
  CreatePayoutRunDto,
  CsatAnswerDto,
  CsatQuery,
  ImportBankStatementDto,
  JournalQuery,
  LiveOrdersQuery,
  LogCallDto,
  LookupQuery,
  MatchBankLineDto,
  PayoutLinePaidDto,
  PayoutPreviewQuery,
  PayoutRunQuery,
  ReassignDto,
  ReassignmentHistoryQuery,
  ReassignmentQueueQuery,
  RecordCodRemittanceDto,
  UpdateAutomationDto,
  UpdateChargebackDto,
  WriteOffQuery,
} from '../dto/admin-support-ops.dto';
import { AUTOMATION_JOBS, type AutomationJob, FinanceAutomationService } from '../services/automation.service';
import { CounterfeitService, UploadedPhoto } from '../../trust/services/counterfeit.service';
import { WriteOffsService } from '../../finance/services/writeoffs.service';
import { CallsCsatService } from '../services/calls-csat.service';
import { CodBankService } from '../../finance/services/cod-bank.service';
import { JournalsService } from '../../finance/services/journals.service';
import { PayoutsService } from '../../finance/services/payouts.service';
import { ReassignmentService } from '../../orders/services/reassignment.service';
import { SupportOpsService } from '../services/support-ops.service';
import { SupportToolsService } from '../services/tools.service';

/** Support and Finance Ops panel (panel design page 7). */
@AdminController('support')
export class SupportOpsController {
  constructor(
    private readonly support: SupportOpsService,
    private readonly reassignment: ReassignmentService,
    private readonly tools: SupportToolsService,
    private readonly callsCsat: CallsCsatService,
  ) {}

  @Get('overview')
  @Can('customers', 'view')
  overview() {
    return this.support.overview();
  }

  @Get('live-orders')
  @Can('orders', 'view')
  liveOrders(@Query() query: LiveOrdersQuery) {
    return this.support.liveOrders(query);
  }

  /* Order reassignment */

  @Get('reassignment')
  @Can('orders', 'view')
  reassignmentQueue(@Query() query: ReassignmentQueueQuery) {
    return this.reassignment.queue(query);
  }

  @Get('reassignment/history')
  @Can('orders', 'view')
  reassignmentHistory(@Query() query: ReassignmentHistoryQuery) {
    return this.reassignment.history(query);
  }

  @Get('reassignment/:subOrderId/candidates')
  @Can('orders', 'view')
  candidates(@Param('subOrderId', ParseUUIDPipe) subOrderId: string) {
    return this.reassignment.candidates(subOrderId);
  }

  @Post('reassignment/:subOrderId')
  @Can('orders', 'edit')
  reassign(
    @Param('subOrderId', ParseUUIDPipe) subOrderId: string,
    @Body() dto: ReassignDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.reassignment.reassign(subOrderId, dto, actorOf(user, req));
  }

  /* Support tools */

  @Get('canned-replies')
  @Can('customers', 'view')
  cannedReplies() {
    return this.tools.cannedReplies();
  }

  @Post('canned-replies')
  @Can('customers', 'edit')
  createCannedReply(
    @Body() dto: CannedReplyDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.tools.saveCannedReply(null, dto, actorOf(user, req));
  }

  @Put('canned-replies/:id')
  @Can('customers', 'edit')
  updateCannedReply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CannedReplyDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.tools.saveCannedReply(id, dto, actorOf(user, req));
  }

  @Delete('canned-replies/:id')
  @Can('customers', 'edit')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteCannedReply(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    await this.tools.deleteCannedReply(id, actorOf(user, req));
  }

  @Post('canned-replies/:id/use')
  @Can('customers', 'view')
  @HttpCode(HttpStatus.NO_CONTENT)
  async useCannedReply(@Param('id', ParseUUIDPipe) id: string) {
    await this.tools.useCannedReply(id);
  }

  @Get('lookup')
  @Can('customers', 'view')
  lookup(@Query() query: LookupQuery, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.tools.lookup(query, actorOf(user, req));
  }

  /* Call-masking log and CSAT surveys */

  @Get('calls')
  @Can('customers', 'view')
  calls(@Query() query: CallQuery) {
    return this.callsCsat.calls(query);
  }

  @Post('calls')
  @Can('customers', 'edit')
  logCall(@Body() dto: LogCallDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.callsCsat.logCall(dto, actorOf(user, req));
  }

  @Get('csat')
  @Can('customers', 'view')
  csat(@Query() query: CsatQuery) {
    return this.callsCsat.csat(query);
  }
}

/** The customer's side of the satisfaction survey, opened from the link in their ticket. */
@Controller('feedback')
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class CsatFeedbackController {
  constructor(private readonly callsCsat: CallsCsatService) {}

  @Get(':token')
  survey(@Param('token') token: string) {
    return this.callsCsat.publicSurvey(token.slice(0, 48));
  }

  @Post(':token')
  @HttpCode(HttpStatus.OK)
  answer(@Param('token') token: string, @Body() dto: CsatAnswerDto) {
    return this.callsCsat.answer(token.slice(0, 48), dto);
  }
}

/** Settlements, payouts, journals and chargebacks (finance side of the panel). */
@AdminController('finance-ops')
export class FinanceDeskController {
  constructor(
    private readonly payouts: PayoutsService,
    private readonly journals: JournalsService,
    private readonly codBank: CodBankService,
    private readonly writeOffs: WriteOffsService,
    private readonly automation: FinanceAutomationService,
  ) {}

  /* Automation */

  @Get('automation')
  @Can('finance', 'view')
  automationStatus() {
    return this.automation.status();
  }

  /** Switches that move money (payout runs, transfers) need a finance approver. */
  @Patch('automation')
  @Can('finance', 'approve')
  updateAutomation(@Body() dto: UpdateAutomationDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.automation.updateSettings(dto, actorOf(user, req));
  }

  @Post('automation/:job/run')
  @Can('finance', 'edit')
  @HttpCode(HttpStatus.OK)
  async runJob(@Param('job') job: string) {
    if (!(AUTOMATION_JOBS as readonly string[]).includes(job))
      throw new BadRequestException('Unknown job');
    return this.automation.run(job as AutomationJob, 'MANUAL');
  }

  /* Write-offs */

  @Get('write-offs')
  @Can('finance', 'view')
  writeOffList(@Query() query: WriteOffQuery) {
    return this.writeOffs.list(query);
  }

  @Post('write-offs')
  @Can('finance', 'edit')
  requestWriteOff(@Body() dto: CreateWriteOffDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.writeOffs.request(dto, actorOf(user, req));
  }

  @Get('payouts/preview')
  @Can('finance', 'view')
  preview(@Query() query: PayoutPreviewQuery) {
    return this.payouts.preview(query);
  }

  @Get('payout-runs')
  @Can('finance', 'view')
  runs(@Query() query: PayoutRunQuery) {
    return this.payouts.runs(query);
  }

  @Post('payout-runs')
  @Can('finance', 'edit')
  createRun(@Body() dto: CreatePayoutRunDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.payouts.createRun(dto, actorOf(user, req));
  }

  @Get('payout-runs/:id')
  @Can('finance', 'view')
  run(@Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.run(id);
  }

  @Post('payout-runs/:id/lines/:lineId/paid')
  @Can('finance', 'edit')
  linePaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() dto: PayoutLinePaidDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.payouts.markLinePaid(id, lineId, dto, actorOf(user, req));
  }

  @Post('payout-runs/:id/cancel')
  @Can('finance', 'edit')
  cancelRun(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPayoutRunDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.payouts.cancelRun(id, dto, actorOf(user, req));
  }

  @Get('journal')
  @Can('finance', 'view')
  journal(@Query() query: JournalQuery) {
    return this.journals.journal(query);
  }

  @Get('chargebacks')
  @Can('finance', 'view')
  chargebacks(@Query() query: ChargebackQuery) {
    return this.journals.chargebacks(query);
  }

  @Post('chargebacks')
  @Can('finance', 'edit')
  createChargeback(
    @Body() dto: CreateChargebackDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.journals.createChargeback(dto, actorOf(user, req));
  }

  @Patch('chargebacks/:id')
  @Can('finance', 'edit')
  updateChargeback(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChargebackDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.journals.updateChargeback(id, dto, actorOf(user, req));
  }

  /* COD remittance */

  @Get('cod/outstanding')
  @Can('finance', 'view')
  codOutstanding(@Query() query: CodOutstandingQuery) {
    return this.codBank.outstanding(query);
  }

  @Get('cod/remittances')
  @Can('finance', 'view')
  codRemittances(@Query() query: CodRemittanceQuery) {
    return this.codBank.remittances(query);
  }

  @Post('cod/remittances')
  @Can('finance', 'edit')
  recordRemittance(
    @Body() dto: RecordCodRemittanceDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.codBank.recordRemittance(dto, actorOf(user, req));
  }

  /* Bank statement */

  @Get('bank-lines')
  @Can('finance', 'view')
  bankLines(@Query() query: BankLineQuery) {
    return this.codBank.lines(query);
  }

  @Post('bank-statement')
  @Can('finance', 'edit')
  importStatement(
    @Body() dto: ImportBankStatementDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.codBank.importStatement(dto, actorOf(user, req));
  }

  @Post('bank-lines/auto-match')
  @Can('finance', 'edit')
  @HttpCode(HttpStatus.OK)
  async autoMatch() {
    return { matched: await this.codBank.autoMatch() };
  }

  @Post('bank-lines/:id/match')
  @Can('finance', 'edit')
  @HttpCode(HttpStatus.OK)
  matchLine(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MatchBankLineDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.codBank.matchLine(id, dto, actorOf(user, req));
  }
}

/** Counterfeit intake (panel design page 7, Support side). */
@AdminController('counterfeit')
export class CounterfeitController {
  constructor(private readonly cases: CounterfeitService) {}

  @Get()
  @Can('trust', 'view')
  list(@Query() query: CounterfeitQuery) {
    return this.cases.list(query);
  }

  @Post()
  @Can('trust', 'edit')
  create(@Body() dto: CreateCounterfeitCaseDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.cases.createByStaff(dto, actorOf(user, req));
  }

  @Get(':id')
  @Can('trust', 'view')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.cases.detail(id);
  }

  @Get(':id/photos/:evidenceId')
  @Can('trust', 'view')
  async photo(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('evidenceId', ParseUUIDPipe) evidenceId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.cases.photo(id, evidenceId);
    res.set({ 'Content-Type': file.contentType, 'Cache-Control': 'private, max-age=3600' });
    return new StreamableFile(file.content);
  }

  @Post(':id/notes')
  @Can('trust', 'edit')
  note(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CounterfeitNoteDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.cases.addNote(id, dto, actorOf(user, req));
  }

  @Post(':id/photos')
  @Can('trust', 'edit')
  @UseInterceptors(FilesInterceptor('photos', 5, { limits: { fileSize: 5 * 1024 * 1024, files: 5 } }))
  photos(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFiles() files: UploadedPhoto[] | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.cases.addPhotos(id, files ?? [], actorOf(user, req));
  }

  @Post(':id/route')
  @Can('trust', 'edit')
  route(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CounterfeitRouteDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.cases.route(id, dto, actorOf(user, req));
  }

  @Post(':id/decide')
  @Can('trust', 'approve')
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CounterfeitDecideDto,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.cases.decide(id, dto, actorOf(user, req));
  }
}

/** The storefront verify page: report a product that looks fake, with up to 3 photos. */
@Controller('authenticity/report')
@Throttle({ default: { limit: 5, ttl: 60_000 } })
export class CounterfeitReportController {
  constructor(private readonly cases: CounterfeitService) {}

  @Post()
  @UseGuards(OptionalJwtAuthGuard)
  @UseInterceptors(FilesInterceptor('photos', 3, { limits: { fileSize: 5 * 1024 * 1024, files: 3 } }))
  report(
    @Body() dto: PublicCounterfeitReportDto,
    @UploadedFiles() files: UploadedPhoto[] | undefined,
    @CurrentUser() user: AuthUser | undefined,
  ) {
    return this.cases.reportFromVerifyPage(dto, files ?? [], user?.id ?? null);
  }
}
