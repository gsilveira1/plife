import {
  AuthUser,
  LinkCreated,
  LinkManifest,
  LoginResponse,
  MfaSetupResponse,
  ProblemDetails,
  TokenResponse,
  UnlockResponse,
  UserProfile,
} from '@personallife/contracts';
import { createZodDto } from 'nestjs-zod';

/** Response schemas for the OpenAPI document. The contracts stay the single source; these are thin wrappers. */
export class ProblemDetailsDto extends createZodDto(ProblemDetails) {}
export class TokenResponseDto extends createZodDto(TokenResponse) {}
export class AuthUserDto extends createZodDto(AuthUser) {}
export class MfaSetupResponseDto extends createZodDto(MfaSetupResponse) {}
export class UserProfileDto extends createZodDto(UserProfile) {}
export class LinkCreatedDto extends createZodDto(LinkCreated) {}
export class UnlockResponseDto extends createZodDto(UnlockResponse) {}
export class LinkManifestDto extends createZodDto(LinkManifest) {}

/** A discriminated union cannot be a class base, so the login response DTO is a named value. */
export const LoginResponseDto = createZodDto(LoginResponse);
Object.defineProperty(LoginResponseDto, 'name', { value: 'LoginResponseDto' });
