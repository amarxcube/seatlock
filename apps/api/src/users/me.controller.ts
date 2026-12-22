import { Body, Controller, Get, Patch } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/auth.decorators.js';
import { UpdateMeDto, toUserDto, type UserDto } from './user.dto.js';
import { UsersService } from './users.service.js';

@Controller('me')
export class MeController {
  constructor(private readonly users: UsersService) {}

  /** operationId: getMe */
  @Get()
  async get(@CurrentUser() user: AuthUser): Promise<UserDto> {
    return toUserDto(await this.users.getCurrent(user.id));
  }

  /** operationId: updateMe */
  @Patch()
  async update(@CurrentUser() user: AuthUser, @Body() body: UpdateMeDto): Promise<UserDto> {
    return toUserDto(await this.users.updateProfile(user.id, body));
  }
}
