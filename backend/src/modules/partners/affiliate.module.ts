import { Module } from '@nestjs/common';
import { AffiliateController } from './controllers/affiliate.controller';
import { AffiliateService } from './services/affiliate.service';
import { WalletModule } from '../users/wallet.module';
import { ReferralRewardListener } from './listeners/referral.listener';

/** Checkout (2.8) creates AffiliateEarning rows for attributed orders; payouts run through Finance (7.2). */
@Module({
  imports: [WalletModule],
  controllers: [AffiliateController],
  providers: [AffiliateService, ReferralRewardListener],
  exports: [AffiliateService],
})
export class AffiliateModule {}
