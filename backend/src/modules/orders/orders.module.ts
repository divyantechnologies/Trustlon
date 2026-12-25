import { Module } from '@nestjs/common';
import { WalletModule } from '../users/wallet.module';
import { InvoiceService } from './services/invoice.service';
import { OrdersController } from './controllers/orders.controller';
import { OrdersService } from './services/orders.service';

@Module({
  imports: [WalletModule],
  controllers: [OrdersController],
  providers: [OrdersService, InvoiceService],
  exports: [OrdersService, InvoiceService],
})
export class OrdersModule {}
