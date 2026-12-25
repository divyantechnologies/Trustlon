import { Module } from '@nestjs/common';
import { AddressesModule } from '../users/addresses.module';
import { WalletModule } from '../users/wallet.module';
import { ReturnsController } from './controllers/returns.controller';
import { ReturnsService } from './services/returns.service';

@Module({
  imports: [AddressesModule, WalletModule],
  controllers: [ReturnsController],
  providers: [ReturnsService],
  exports: [ReturnsService],
})
export class ReturnsModule {}
