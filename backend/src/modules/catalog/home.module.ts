import { Module } from '@nestjs/common';
import { CatalogModule } from './catalog.module';
import { MarketingModule } from './marketing.module';
import { ShoppingModule } from '../orders/shopping.module';
import { StoresModule } from '../vendors/stores.module';
import { HomeController } from './controllers/home.controller';
import { HomeService } from './services/home.service';
import { RecommendationsService } from './services/recommendations.service';

@Module({
  imports: [CatalogModule, StoresModule, ShoppingModule, MarketingModule],
  controllers: [HomeController],
  providers: [HomeService, RecommendationsService],
})
export class HomeModule {}
