import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { LocationModule } from '../location/location.module';
import { StoresController } from './controllers/stores.controller';
import { StoresService } from './services/stores.service';
import { SellerDeliveryController } from './controllers/seller-delivery.controller';
import { SellerDeliveryService } from './services/seller-delivery.service';

@Module({
  imports: [CatalogModule, LocationModule],
  controllers: [StoresController, SellerDeliveryController],
  providers: [StoresService, SellerDeliveryService],
  exports: [StoresService],
})
export class StoresModule {}
