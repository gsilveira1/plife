import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiResponse, ApiTags } from '@nestjs/swagger';
import { UpdateProfileRequest } from '@personallife/contracts';
import type { UserProfile } from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';
import type { RequestWithPrincipal } from '../authz/principal';
import { Authenticated } from '../common/decorators/authenticated.decorator';
import { ProblemDetailsDto, UserProfileDto } from '../common/response-dtos';
import { UsersService } from './users.service';

class UpdateProfileDto extends createZodDto(UpdateProfileRequest) {}

function userId(request: RequestWithPrincipal): string {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal.userId;
}

@ApiTags('users')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Authenticated()
  @Get('me')
  @ApiOkResponse({ type: UserProfileDto })
  me(@Req() request: RequestWithPrincipal): Promise<UserProfile> {
    return this.users.profile(userId(request));
  }

  @Authenticated()
  @Put('me')
  @ApiOkResponse({ type: UserProfileDto })
  update(
    @Req() request: RequestWithPrincipal,
    @Body() body: UpdateProfileDto,
  ): Promise<UserProfile> {
    return this.users.updateProfile(userId(request), body);
  }
}
