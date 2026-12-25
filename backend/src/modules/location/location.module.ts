import { Module } from '@nestjs/common';
import { CitySearchService } from './services/city-search.service';
import { CheckoutPincodeController, CountriesController, LocationController } from './controllers/location.controller';
import { PincodeService } from './services/pincode.service';

@Module({
  controllers: [LocationController, CheckoutPincodeController, CountriesController],
  providers: [PincodeService, CitySearchService],
  exports: [PincodeService],
})
export class LocationModule {}
