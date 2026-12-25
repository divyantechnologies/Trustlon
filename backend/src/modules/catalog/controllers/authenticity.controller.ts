import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthenticityService } from '../services/authenticity.service';
import { ScanDto } from '../dto/authenticity.dto';

/** Public: check that a product's code is genuine. */
@Controller('authenticity')
export class AuthenticityController {
  constructor(private readonly authenticity: AuthenticityService) {}

  @Post('scan')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  scan(@Body() dto: ScanDto) {
    return this.authenticity.scan(dto);
  }
}
