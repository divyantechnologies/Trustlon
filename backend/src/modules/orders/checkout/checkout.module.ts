import { Module } from '@nestjs/common';
import { ShoppingModule } from '../cart/shopping.module';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { PaymentsService } from './payments.service';
import { NotificationsModule } from '../../notifications/notifications.module';
@Module({ imports: [ShoppingModule, NotificationsModule], controllers: [CheckoutController], providers: [CheckoutService, PaymentsService] })
export class CheckoutModule {}
