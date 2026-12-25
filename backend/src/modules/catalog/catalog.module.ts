import { Module } from '@nestjs/common';
import { LocationModule } from '../location/location.module';
import { CatalogController } from './controllers/catalog.controller';
import { CategoriesService } from './services/categories.service';
import { PricingService } from './services/pricing.service';
import { ProductsService } from './services/products.service';
import { SearchService } from './services/search.service';
import { ProductSearchService } from './services/product-search.service';

@Module({
  imports: [LocationModule],
  controllers: [CatalogController],
  providers: [
    CategoriesService,
    ProductsService,
    PricingService,
    SearchService,
    ProductSearchService,
  ],
  exports: [CategoriesService, ProductsService, PricingService],
})
export class CatalogModule {}
