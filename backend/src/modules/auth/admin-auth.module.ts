import { Module } from '@nestjs/common';
import { AuthModule } from './auth.module';
import { AdminAuthController } from './controllers/admin-auth.controller';
import { AdminAuthService } from './services/admin-auth.service';
import { AdminRefreshCookie } from './services/admin-refresh-cookie';

@Module({
  imports: [AuthModule],
  controllers: [AdminAuthController],
  providers: [AdminAuthService, AdminRefreshCookie],
  exports: [AdminAuthService],
})
export class AdminAuthModule {}
