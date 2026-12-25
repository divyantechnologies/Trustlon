import { Module } from '@nestjs/common';
import { ShoppingModule } from './shopping.module';
import { CheckoutController } from './controllers/checkout.controller';
import { CheckoutService } from './services/checkout.service';
import { PaymentsService } from './services/payments.service';
import { NotificationsModule } from '../../infrastructure/notifications/notifications.module';
@Module({ imports: [ShoppingModule, NotificationsModule], controllers: [CheckoutController], providers: [CheckoutService, PaymentsService] })
export class CheckoutModule {}
