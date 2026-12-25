import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { CartService } from './services/cart.service';
import { RecentlyViewedService } from './services/recently-viewed.service';
import { CartController, RecentlyViewedController, WishlistController } from './controllers/shopping.controller';
import { ShoppingListener } from './listeners/shopping.listener';
import { WishlistService } from './services/wishlist.service';

@Module({
  imports: [CatalogModule],
  controllers: [CartController, RecentlyViewedController, WishlistController],
  providers: [CartService, WishlistService, RecentlyViewedService, ShoppingListener],
  exports: [CartService, RecentlyViewedService],
})
export class ShoppingModule {}
