import { Module } from '@nestjs/common';
import { B2bController } from './controllers/b2b.controller';
import { B2bService } from './services/b2b.service';

@Module({
  controllers: [B2bController],
  providers: [B2bService],
  exports: [B2bService],
})
export class B2bModule {}
