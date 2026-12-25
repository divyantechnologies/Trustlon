import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../infrastructure/notifications/notifications.module';
import { AuthController } from './controllers/auth.controller';
import { AuthService } from './services/auth.service';
import { RefreshCookie } from './services/refresh-cookie';
import { OtpService } from './services/otp.service';
import { SessionService } from './services/session.service';

@Module({
  imports: [NotificationsModule],
  controllers: [AuthController],
  providers: [AuthService, OtpService, SessionService, RefreshCookie],
  exports: [SessionService, OtpService, RefreshCookie],
})
export class AuthModule {}
