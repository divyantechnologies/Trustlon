import { Module } from '@nestjs/common';
import { AuthenticityController } from './authenticity.controller';
import { AuthenticityService } from './authenticity.service';

@Module({
  controllers: [AuthenticityController],
  providers: [AuthenticityService],
})
export class AuthenticityModule {}
