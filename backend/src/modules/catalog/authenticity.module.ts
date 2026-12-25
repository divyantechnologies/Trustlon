import { Module } from '@nestjs/common';
import { AuthenticityController } from './controllers/authenticity.controller';
import { AuthenticityService } from './services/authenticity.service';

@Module({
  controllers: [AuthenticityController],
  providers: [AuthenticityService],
})
export class AuthenticityModule {}
