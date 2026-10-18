import {
  ChangePasswordRequest,
  ConfirmRegistrationRequest,
  LoginRequest,
  MfaEnableRequest,
  MfaVerifyRequest,
  PasswordResetConfirm,
  PasswordResetRequest,
  RegisterTrainerRequest,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

export class RegisterDto extends createZodDto(RegisterTrainerRequest) {}
export class ConfirmRegistrationDto extends createZodDto(ConfirmRegistrationRequest) {}
export class LoginDto extends createZodDto(LoginRequest) {}
export class MfaVerifyDto extends createZodDto(MfaVerifyRequest) {}
export class MfaEnableDto extends createZodDto(MfaEnableRequest) {}
export class PasswordResetRequestDto extends createZodDto(PasswordResetRequest) {}
export class PasswordResetConfirmDto extends createZodDto(PasswordResetConfirm) {}
export class ChangePasswordDto extends createZodDto(ChangePasswordRequest) {}
