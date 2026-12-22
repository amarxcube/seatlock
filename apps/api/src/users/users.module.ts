import { Module } from '@nestjs/common';
import { MeController } from './me.controller.js';
import { PasswordService } from './password.service.js';
import { UsersRepository } from './users.repository.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [MeController],
  providers: [UsersService, UsersRepository, PasswordService],
  exports: [UsersService, PasswordService],
})
export class UsersModule {}
