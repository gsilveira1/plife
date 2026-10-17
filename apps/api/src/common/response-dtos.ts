import {
  AnamnesisDetail,
  AnamnesisPage,
  AnamnesisRequestCreated,
  AnamnesisTemplate,
  AnamnesisTemplateList,
  AuthUser,
  LinkAnamnesisView,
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
export class AnamnesisTemplateDto extends createZodDto(AnamnesisTemplate) {}
export class AnamnesisTemplateListDto extends createZodDto(AnamnesisTemplateList) {}
export class AnamnesisRequestCreatedDto extends createZodDto(AnamnesisRequestCreated) {}
export class AnamnesisPageDto extends createZodDto(AnamnesisPage) {}
export class AnamnesisDetailDto extends createZodDto(AnamnesisDetail) {}
export class LinkAnamnesisViewDto extends createZodDto(LinkAnamnesisView) {}

/** A discriminated union cannot be a class base, so the login response DTO is a named value. */
export const LoginResponseDto = createZodDto(LoginResponse);
Object.defineProperty(LoginResponseDto, 'name', { value: 'LoginResponseDto' });
