import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AccessTokenService } from './access-token.service.js';
import { RefreshTokenRepository } from './refresh-token.repository.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [JwtModule.register({})],
  providers: [SessionsService, RefreshTokenRepository, AccessTokenService],
  exports: [SessionsService, AccessTokenService],
})
export class SessionsModule {}
