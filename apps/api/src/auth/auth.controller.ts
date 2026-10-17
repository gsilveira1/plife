import { Body, Controller, Get, HttpCode, Post, Put, Req, Res } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type {
  AuthUser,
  LoginResponse,
  MfaSetupResponse,
  TokenResponse,
} from '@personallife/contracts';
import type { Request, Response } from 'express';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { Authenticated } from '../common/decorators/authenticated.decorator';
import { Public } from '../common/decorators/public.decorator';
import {
  AuthUserDto,
  LoginResponseDto,
  MfaSetupResponseDto,
  ProblemDetailsDto,
  TokenResponseDto,
} from '../common/response-dtos';
import { AUTH_THROTTLE } from '../common/throttle';
import { AuthService, REFRESH_COOKIE } from './auth.service';
import {
  ChangePasswordDto,
  LoginDto,
  MfaEnableDto,
  MfaVerifyDto,
  PasswordResetConfirmDto,
  PasswordResetRequestDto,
  RegisterDto,
} from './dto';

function cookieOf(request: Request): string | undefined {
  const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
  return cookies?.[REFRESH_COOKIE];
}

function userOf(request: RequestWithPrincipal): UserPrincipal {
  const principal = request.principal;
  if (principal?.kind !== 'user') throw new Error('User principal expected');
  return principal;
}

@ApiTags('auth')
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('register')
  @ApiOperation({ summary: 'Creates the trainer account and the tenant (RN04)' })
  @ApiCreatedResponse({ type: TokenResponseDto })
  register(
    @Body() body: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    return this.auth.register(body, response);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('login')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Login with e-mail and password. MFA users receive an mfaToken. A platform user without MFA gets 403 MFA_REQUIRED with an mfaToken for the setup.',
  })
  @ApiOkResponse({ type: LoginResponseDto })
  login(
    @Body() body: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    return this.auth.login(body, response);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('mfa/verify')
  @HttpCode(200)
  @ApiOkResponse({ type: TokenResponseDto })
  verifyMfa(
    @Body() body: MfaVerifyDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    return this.auth.verifyMfa(body.mfaToken, body.code, response);
  }

  @Authenticated({ allowMfaSetupToken: true })
  @Throttle({ default: AUTH_THROTTLE })
  @ApiBearerAuth()
  @Post('mfa/setup')
  @HttpCode(200)
  @ApiOkResponse({ type: MfaSetupResponseDto })
  mfaSetup(@Req() request: RequestWithPrincipal): Promise<MfaSetupResponse> {
    return this.auth.mfaSetup(userOf(request));
  }

  @Authenticated({ allowMfaSetupToken: true })
  @Throttle({ default: AUTH_THROTTLE })
  @ApiBearerAuth()
  @Post('mfa/enable')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirms the TOTP code, enables MFA, and returns a full session' })
  @ApiOkResponse({ type: TokenResponseDto })
  mfaEnable(
    @Req() request: RequestWithPrincipal,
    @Body() body: MfaEnableDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    return this.auth.mfaEnable(userOf(request), body.code, response);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Rotates the refresh cookie and returns a new access token' })
  @ApiOkResponse({ type: TokenResponseDto })
  refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    return this.auth.refresh(cookieOf(request), response);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(cookieOf(request), response);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post(['password/forgot', 'password-reset'])
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Always 202. Sends a reset e-mail when the account exists. Alias: POST /v1/auth/password-reset.',
  })
  async forgot(@Body() body: PasswordResetRequestDto): Promise<void> {
    await this.auth.forgotPassword(body.email);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post(['password/reset', 'password-reset/confirm'])
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Sets a new password with the e-mailed token. Alias: POST /v1/auth/password-reset/confirm.',
  })
  async reset(@Body() body: PasswordResetConfirmDto): Promise<void> {
    await this.auth.resetPassword(body);
  }

  @Authenticated()
  @ApiBearerAuth()
  @Put('password')
  @HttpCode(204)
  async changePassword(
    @Req() request: RequestWithPrincipal,
    @Body() body: ChangePasswordDto,
  ): Promise<void> {
    await this.auth.changePassword(userOf(request), body);
  }

  @Authenticated()
  @ApiBearerAuth()
  @Get('me')
  @ApiOkResponse({ type: AuthUserDto })
  me(@Req() request: RequestWithPrincipal): Promise<AuthUser> {
    return this.auth.me(userOf(request));
  }
}
