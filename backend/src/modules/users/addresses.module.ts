import { Module } from '@nestjs/common';
import { LocationModule } from '../location/location.module';
import { AddressesController } from './controllers/addresses.controller';
import { AddressesService } from './services/addresses.service';

@Module({
  imports: [LocationModule],
  controllers: [AddressesController],
  providers: [AddressesService],
  exports: [AddressesService],
})
export class AddressesModule {}
