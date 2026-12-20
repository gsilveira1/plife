import { Body, Controller, Get, HttpCode, Post, Put, Req, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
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
  RegisterAccepted,
  RegistrationPreview,
  TokenResponse,
} from '@personallife/contracts';
import type { Request, Response } from 'express';
import { userOf } from '../authz/principal';
import type { RequestWithPrincipal } from '../authz/principal';
import { Authenticated } from '../common/decorators/authenticated.decorator';
import { Public } from '../common/decorators/public.decorator';
import {
  AuthUserDto,
  LoginResponseDto,
  MfaSetupResponseDto,
  ProblemDetailsDto,
  RegisterAcceptedDto,
  RegistrationPreviewDto as RegistrationPreviewResponseDto,
  TokenResponseDto,
} from '../common/response-dtos';
import { AUTH_THROTTLE } from '../common/throttle';
import { AuthService, REFRESH_COOKIE } from './auth.service';
import {
  ChangePasswordDto,
  ConfirmRegistrationDto,
  LoginDto,
  MfaEnableDto,
  MfaSetupDto,
  MfaVerifyDto,
  PasswordResetConfirmDto,
  PasswordResetRequestDto,
  RegisterDto,
  RegistrationPreviewDto,
} from './dto';

function cookieOf(request: Request): string | undefined {
  const cookies = (request as Request & { cookies?: Record<string, string> }).cookies;
  return cookies?.[REFRESH_COOKIE];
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
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Always 202 after a fixed floor (S8). A new e-mail gets a confirmation link; a known e-mail gets a notice. The body has no password: the person chooses it on the confirmation page. The account exists after POST /v1/auth/register/confirm (RN04).',
  })
  @ApiAcceptedResponse({ type: RegisterAcceptedDto })
  @ApiConflictResponse({
    description: 'TERMS_VERSION_MISMATCH: acceptedTermsVersion is not the current terms version',
    type: ProblemDetailsDto,
  })
  register(@Body() body: RegisterDto, @Req() request: Request): Promise<RegisterAccepted> {
    return this.auth.register(body, request.ip);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('register/preview')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'The e-mail of an open sign-up, for the confirmation page (P2-S4). Opens no session and changes nothing.',
  })
  @ApiOkResponse({ type: RegistrationPreviewResponseDto })
  @ApiNotFoundResponse({
    description: 'REGISTRATION_TOKEN_INVALID: the token is used, expired, or unknown',
    type: ProblemDetailsDto,
  })
  previewRegistration(@Body() body: RegistrationPreviewDto): Promise<RegistrationPreview> {
    return this.auth.previewRegistration(body.token);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE })
  @Post('register/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Creates the trainer account and the tenant with the e-mailed token and the chosen password, and opens the session (RN04, S8)',
  })
  @ApiOkResponse({ type: TokenResponseDto })
  @ApiNotFoundResponse({
    description: 'REGISTRATION_TOKEN_INVALID: the token is used, expired, or unknown',
    type: ProblemDetailsDto,
  })
  confirmRegistration(
    @Body() body: ConfirmRegistrationDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TokenResponse> {
    return this.auth.confirmRegistration(body, response);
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
  mfaSetup(
    @Req() request: RequestWithPrincipal,
    @Body() body: MfaSetupDto,
  ): Promise<MfaSetupResponse> {
    return this.auth.mfaSetup(userOf(request), body.password);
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
  async forgot(@Body() body: PasswordResetRequestDto, @Req() request: Request): Promise<void> {
    await this.auth.forgotPassword(body.email, request.ip);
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
