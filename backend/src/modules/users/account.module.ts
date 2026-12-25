import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { WalletModule } from './wallet.module';
import { AccountController } from './controllers/account.controller';
import { AccountService } from './services/account.service';

@Module({
  imports: [OrdersModule, WalletModule],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
