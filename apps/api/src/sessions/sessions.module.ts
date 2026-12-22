import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module.js';
import { AccessTokenService } from './access-token.service.js';
import { RefreshTokenRepository } from './refresh-token.repository.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [JwtModule.register({}), UsersModule],
  providers: [SessionsService, RefreshTokenRepository, AccessTokenService],
  exports: [SessionsService, AccessTokenService],
})
export class SessionsModule {}
