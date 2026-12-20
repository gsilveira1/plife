import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { permissionsOf } from '@personallife/authz';
import type {
  AuthUser,
  ChangePasswordRequest,
  ConfirmRegistrationRequest,
  LoginRequest,
  LoginResponse,
  MembershipSummary,
  MfaSetupResponse,
  PasswordResetConfirm,
  RegisterAccepted,
  RegisterTrainerRequest,
  RegistrationPreview,
  TokenResponse,
} from '@personallife/contracts';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import { LOGIN_LOCK_POLICY, isLocked } from '../common/attempt-lock';
import { Clock } from '../common/clock';
import { PlatformConfigService } from '../common/platform-config.service';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { sha256Hex, toBytes } from '../crypto/crypto.service';
import { PasswordService } from '../crypto/password.service';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import { TenancyService } from '../tenancy/tenancy.service';
import { getLogger } from '../telemetry/logger';
import { accountLockedError } from './account-locked';
import { AuthMailLimits } from './auth-mail-limits';
import { AuthMailSender } from './auth-mail.queue';
import { MfaChallengeService } from './mfa-challenge.service';
import { MfaService } from './mfa.service';
import { withMinimumDuration } from './minimum-duration';
import { PendingRegistrationsRepository } from './pending-registrations.repository';
import { RefreshTokenService } from './refresh-token.service';
import { TokenService } from './token.service';

export const REFRESH_COOKIE = 'pl_refresh';

/** Fixed floor of `POST /v1/auth/password/forgot` (review S8). It is longer than the work for a known e-mail. */
export const FORGOT_PASSWORD_FLOOR_MS = 400;

/**
 * Fixed floor of `POST /v1/auth/register` (review S8). Wave C: the route does no argon2id work. The floor is
 * longer than the slower path (a new e-mail: the pending row and the send of `auth.mail`) under load, with a
 * margin of about 6 times. Measure of 2026-10-18 (work only, 25 parallel requests, with argon2 logins in
 * parallel): a new e-mail p99 64 ms, max 67 ms; a known e-mail p99 17 ms, max 17 ms
 * (`docs/implementation-plan.md`, section 8.3).
 */
export const REGISTER_FLOOR_MS = 400;

/** A used, expired, or unknown registration token (S8). The answer is the same for each case. */
export class RegistrationTokenInvalidError extends DomainError {
  constructor() {
    super('REGISTRATION_TOKEN_INVALID', 404, 'Registration token is invalid or expired');
  }
}

/** P2-S6: the sign-up accepted a terms version that is not the current version of the platform. */
export class TermsVersionMismatchError extends DomainError {
  constructor() {
    super('TERMS_VERSION_MISMATCH', 409, 'The accepted terms version is not the current version');
  }
}

interface MembershipRow {
  tenantId: string | null;
  roleId: string;
  role: {
    id: string;
    key: string;
    scope: 'PLATFORM' | 'TENANT';
    permissions: { permission: string }[];
  };
  tenant: { id: string; name: string; plan: 'FREE' | 'START' | 'PRO' | 'STUDIO' } | null;
  createdAt: Date;
}

interface SessionShape {
  tenantId: string | null;
  roleIds: string[];
  permissions: string[];
  memberships: MembershipSummary[];
}

/** Login, registration, refresh, MFA, and password flows (section 7.5). */
@Injectable()
export class AuthService {
  private readonly logger = getLogger('auth');

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly tenancy: TenancyService,
    private readonly audit: AuditService,
    private readonly mfa: MfaService,
    private readonly mfaChallenge: MfaChallengeService,
    private readonly clock: Clock,
    private readonly pendingRegistrations: PendingRegistrationsRepository,
    private readonly mailSender: AuthMailSender,
    private readonly mailLimits: AuthMailLimits,
    private readonly platformConfig: PlatformConfigService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ---------------------------------------------------------------------------
  // Registration (RN04)
  // ---------------------------------------------------------------------------

  /**
   * Review S8 (section 16.4): the answer is 202 for a new and for a known e-mail, after the same fixed floor.
   * - A new e-mail: the sign-up waits in `pending_registrations` and `auth.mail` sends the confirmation link.
   * - An open sign-up (P2-S1): the row does not change; `auth.mail` sends the confirmation link again.
   * - A known e-mail: `auth.mail` sends a notice with the link of the forgot-password page (no token).
   * - Over the daily limit of the IP address (P2-S3): nothing changes and no e-mail goes out.
   * Wave C: the sign-up has no password, so the route does no argon2id work. The account exists only after
   * `confirmRegistration`, where the person chooses the password.
   */
  async register(input: RegisterTrainerRequest, ip?: string): Promise<RegisterAccepted> {
    // P2-S6: the version check does not depend on the e-mail, so it can answer before the floor.
    await this.requireCurrentTerms(input.acceptedTermsVersion);
    await withMinimumDuration(REGISTER_FLOOR_MS, async () => {
      if (!(await this.mailLimits.allowIp(ip, 'register'))) return;
      const existing = await this.prisma.base.user.findUnique({
        where: { email: input.email },
        select: { id: true },
      });
      if (existing) {
        await this.mailSender.send({ kind: 'REGISTER_NOTICE', subjectId: existing.id });
        return;
      }
      const now = this.clock.now();
      const expiresAt = new Date(now.getTime() + this.config.REGISTRATION_TTL_HOURS * 3600_000);
      const pendingId = await this.pendingRegistrations.record(
        {
          email: input.email,
          name: input.name,
          tenantName: input.tenantName ?? null,
          acceptedTermsVersion: input.acceptedTermsVersion,
        },
        now,
        expiresAt,
      );
      if (pendingId) await this.mailSender.send({ kind: 'REGISTER_CONFIRM', subjectId: pendingId });
    });
    return { status: 'CONFIRMATION_SENT' };
  }

  /**
   * P2-S6: the accepted version must be the current `PlatformConfig.termsVersion`. When the platform has no
   * valid config row (`termsVersion` null), the API accepts the version, as the consent of the client link
   * does (`MagicLinksService`).
   */
  private async requireCurrentTerms(version: string): Promise<void> {
    const { termsVersion } = await this.platformConfig.get();
    if (termsVersion !== null && termsVersion !== version) throw new TermsVersionMismatchError();
  }

  /**
   * `POST /v1/auth/register/preview` (wave C, P2-S4): the e-mail of an open sign-up, so that the confirmation
   * page shows the address before the person chooses the password. It opens no session and changes
   * nothing. It gives the same 404 as the confirmation for a used, expired, or unknown token, and for an
   * e-mail that has an account now.
   */
  async previewRegistration(token: string): Promise<RegistrationPreview> {
    const row = await this.pendingRegistrations.findOpenByTokenHash(
      sha256Hex(token),
      this.clock.now(),
    );
    if (!row) throw new RegistrationTokenInvalidError();
    const existing = await this.prisma.base.user.findUnique({
      where: { email: row.email },
      select: { id: true },
    });
    if (existing) throw new RegistrationTokenInvalidError();
    return { email: row.email };
  }

  /**
   * `POST /v1/auth/register/confirm` (S8, wave C): the token of the e-mail and the password that the person
   * chooses create the account and open the session. One transaction claims the pending row and creates
   * the user, the tenant, the memberships, the data key, and the audit row with the accepted terms (the
   * consent of RN04). So a failure leaves no user without a tenant, and the link still works after it.
   * The claim deletes the row only while it has the token and is open, so a token works only one time,
   * also with concurrent requests. A used, expired, or unknown token, and an e-mail that has an account
   * now, give 404 `REGISTRATION_TOKEN_INVALID`.
   */
  async confirmRegistration(
    input: ConfirmRegistrationRequest,
    response: Response,
  ): Promise<TokenResponse> {
    const now = this.clock.now();
    const tokenHash = sha256Hex(input.token);
    const row = await this.pendingRegistrations.findOpenByTokenHash(tokenHash, now);
    if (!row) throw new RegistrationTokenInvalidError();
    const passwordHash = await this.passwords.hash(input.password);
    const tenantId = randomUUID();
    const user = await this.prisma.forTenant(tenantId).$transaction(async (tx) => {
      if (!(await this.pendingRegistrations.claim(tx, row.id, tokenHash, now))) return null;
      const existing = await tx.user.findUnique({
        where: { email: row.email },
        select: { id: true },
      });
      if (existing) return null;
      const created = await tx.user.create({
        data: { email: row.email, passwordHash, name: row.name },
      });
      await this.tenancy.createTenantIn(tx, tenantId, {
        name: row.tenantName ?? row.name,
        ownerUserId: created.id,
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: created.id,
          action: 'auth.register',
          targetId: tenantId,
          reason: `terms:${row.acceptedTermsVersion}`,
        },
        tx,
      );
      return created;
    });
    if (!user) throw new RegistrationTokenInvalidError();
    return this.issueSession(user, response);
  }

  // ---------------------------------------------------------------------------
  // Login with atomic lockout (reserve the attempt, then verify)
  // ---------------------------------------------------------------------------

  async login(input: LoginRequest, response: Response): Promise<LoginResponse> {
    const now = this.clock.now();
    const user = await this.prisma.base.user.findUnique({ where: { email: input.email } });
    if (!user) {
      await this.passwords.burn(input.password);
      throw new UnauthenticatedError('Invalid credentials', 'CREDENTIALS_INVALID');
    }
    if (isLocked({ failedAttempts: user.failedLoginAttempts, lockedUntil: user.lockedUntil }, now))
      throw accountLockedError(user.lockedUntil, now);

    const reserved = await this.reserveLoginAttempt(user.id, now);
    if (!reserved) {
      const fresh = await this.prisma.base.user.findUniqueOrThrow({ where: { id: user.id } });
      throw accountLockedError(fresh.lockedUntil, now);
    }

    const valid = await this.passwords.verify(user.passwordHash, input.password);
    if (!valid) {
      if (reserved.lockedUntil && isLocked(reserved, now)) {
        await this.audit.record({
          tenantId: null,
          actorType: 'USER',
          actorId: user.id,
          action: 'auth.login_locked',
        });
        this.logger.warn({ userId: user.id }, 'login locked after repeated failures');
        throw accountLockedError(reserved.lockedUntil, now);
      }
      throw new UnauthenticatedError('Invalid credentials', 'CREDENTIALS_INVALID');
    }

    await this.prisma.base.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });

    if (user.mfaEnabled) {
      return { mfaRequired: true, mfaToken: await this.tokens.signMfaToken(user.id, 'login', now) };
    }
    const shape = await this.sessionShape(user.id);
    if (shape.memberships.some((m) => m.roleScope === 'PLATFORM')) {
      // RN05: platform users must have MFA. The setup token opens only /auth/mfa/setup and /auth/mfa/enable.
      throw new ForbiddenError('MFA is required for platform users', 'MFA_REQUIRED', {
        mfaToken: await this.tokens.signMfaToken(user.id, 'setup', now),
      });
    }
    const session = await this.issueSession(user, response, shape);
    return { mfaRequired: false, ...session };
  }

  /** Atomic reserve: increments the counter and locks at the limit. Returns null when the account is locked. */
  private async reserveLoginAttempt(
    userId: string,
    now: Date,
  ): Promise<{ failedAttempts: number; lockedUntil: Date | null } | null> {
    const lockUntil = new Date(now.getTime() + LOGIN_LOCK_POLICY.lockMs);
    const rows = await this.prisma.base.$queryRaw<
      { failedLoginAttempts: number; lockedUntil: Date | null }[]
    >`
      UPDATE "users"
      SET "failedLoginAttempts" = CASE WHEN "lockedUntil" IS NOT NULL THEN 1 ELSE "failedLoginAttempts" + 1 END,
          "lockedUntil" = CASE
            WHEN (CASE WHEN "lockedUntil" IS NOT NULL THEN 1 ELSE "failedLoginAttempts" + 1 END) >= ${LOGIN_LOCK_POLICY.maxFailures}
            THEN ${lockUntil}::timestamptz ELSE NULL END,
          "updatedAt" = ${now}::timestamptz
      WHERE id = ${userId}::uuid AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${now}::timestamptz)
      RETURNING "failedLoginAttempts", "lockedUntil"`;
    const row = rows[0];
    if (!row) return null;
    return { failedAttempts: row.failedLoginAttempts, lockedUntil: row.lockedUntil };
  }

  // ---------------------------------------------------------------------------
  // MFA
  // ---------------------------------------------------------------------------

  async verifyMfa(mfaToken: string, code: string, response: Response): Promise<TokenResponse> {
    let claims: { sub: string; purpose: string };
    try {
      claims = await this.tokens.verifyMfaToken(mfaToken);
    } catch {
      throw new UnauthenticatedError('Invalid or expired MFA token', 'MFA_INVALID');
    }
    if (claims.purpose !== 'login')
      throw new UnauthenticatedError('Invalid or expired MFA token', 'MFA_INVALID');
    const user = await this.prisma.base.user.findUnique({ where: { id: claims.sub } });
    if (!user || !user.mfaEnabled || !user.mfaSecretCiphertext)
      throw new UnauthenticatedError('MFA is not enabled', 'MFA_INVALID');
    await this.mfaChallenge.check(user, code);
    return this.issueSession(user, response);
  }

  /**
   * A full session must send the current password again, so a stolen access token alone cannot set up MFA
   * on an account that has none. A setup token already proved the password at the login.
   */
  async mfaSetup(principal: UserPrincipal, password?: string): Promise<MfaSetupResponse> {
    const user = await this.requireUser(principal.userId);
    if (user.mfaEnabled) throw new ConflictError('MFA is already enabled');
    if (principal.mfaPurpose !== 'setup') await this.requireCurrentPassword(user, password);
    const secret = this.mfa.newSecret();
    await this.prisma.base.user.update({
      where: { id: user.id },
      data: { mfaSecretCiphertext: toBytes(this.mfa.encryptSecret(user.id, secret)) },
    });
    return { otpauthUrl: this.mfa.otpauthUrl(user.email, secret), secret };
  }

  private async requireCurrentPassword(user: User, password: string | undefined): Promise<void> {
    if (!password)
      throw new DomainError('CURRENT_PASSWORD_REQUIRED', 400, 'The current password is required');
    if (!(await this.passwords.verify(user.passwordHash, password)))
      throw new UnauthenticatedError('Current password is wrong', 'CREDENTIALS_INVALID');
  }

  /** Confirms the TOTP code, enables MFA, and returns a full session (completes a pending platform login). */
  async mfaEnable(
    principal: UserPrincipal,
    code: string,
    response: Response,
  ): Promise<TokenResponse> {
    const user = await this.requireUser(principal.userId);
    if (user.mfaEnabled) throw new ConflictError('MFA is already enabled');
    if (!user.mfaSecretCiphertext)
      throw new DomainError('MFA_INVALID', 409, 'Run the MFA setup first');
    await this.mfaChallenge.check(user, code);
    const updated = await this.prisma.base.user.update({
      where: { id: user.id },
      data: { mfaEnabled: true },
    });
    await this.audit.record({
      tenantId: null,
      actorType: 'USER',
      actorId: user.id,
      action: 'auth.mfa_enabled',
    });
    return this.issueSession(updated, response);
  }

  // ---------------------------------------------------------------------------
  // Refresh and logout
  // ---------------------------------------------------------------------------

  async refresh(cookieToken: string | undefined, response: Response): Promise<TokenResponse> {
    if (!cookieToken) throw new UnauthenticatedError('Missing refresh token');
    let rotated: { userId: string; next: { token: string; expiresAt: Date } };
    try {
      rotated = await this.refreshTokens.rotate(cookieToken);
    } catch (error) {
      this.clearCookie(response);
      throw error;
    }
    const user = await this.requireUser(rotated.userId);
    const shape = await this.sessionShape(user.id);
    const access = await this.tokens.signAccessToken(
      { sub: user.id, tenantId: shape.tenantId, roleIds: shape.roleIds },
      this.clock.now(),
    );
    this.setCookie(response, rotated.next.token, rotated.next.expiresAt);
    return {
      accessToken: access.token,
      expiresIn: access.expiresIn,
      user: this.toAuthUser(user, shape),
    };
  }

  async logout(cookieToken: string | undefined, response: Response): Promise<void> {
    if (cookieToken) await this.refreshTokens.revokeFamily(cookieToken);
    this.clearCookie(response);
  }

  // ---------------------------------------------------------------------------
  // Password
  // ---------------------------------------------------------------------------

  /**
   * Review S8: the answer is the same for a known and an unknown e-mail, and it comes after the same
   * fixed floor. The `auth.mail` job makes the reset token and sends the e-mail after the answer, so that
   * the time of the mail transport is not visible either.
   */
  async forgotPassword(email: string, ip?: string): Promise<void> {
    await withMinimumDuration(FORGOT_PASSWORD_FLOOR_MS, async () => {
      // P2-S3: over the daily limit of the IP address, no e-mail goes out (the answer is still 202).
      if (!(await this.mailLimits.allowIp(ip, 'forgot-password'))) return;
      const user = await this.prisma.base.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (!user) return;
      await this.mailSender.send({ kind: 'PASSWORD_RESET', subjectId: user.id });
    });
  }

  /**
   * Item 13 (patch 2, wave C): the claim of the token is atomic. The update sets `usedAt` only while the
   * token is open, so two parallel requests with one token cannot both change the password. The same
   * transaction removes the other open tokens of the user.
   */
  async resetPassword(input: PasswordResetConfirm): Promise<void> {
    const now = this.clock.now();
    const row = await this.prisma.base.passwordResetToken.findUnique({
      where: { tokenHash: sha256Hex(input.token) },
      select: { id: true, userId: true, usedAt: true, expiresAt: true },
    });
    if (!row || row.usedAt || row.expiresAt.getTime() <= now.getTime())
      throw new NotFoundError('Reset token is invalid or expired');
    const passwordHash = await this.passwords.hash(input.password);
    const claimed = await this.prisma.base.$transaction(async (tx) => {
      const claim = await tx.passwordResetToken.updateMany({
        where: { id: row.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claim.count !== 1) return false;
      await tx.user.update({
        where: { id: row.userId },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      });
      await tx.refreshToken.updateMany({
        where: { userId: row.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.passwordResetToken.deleteMany({ where: { userId: row.userId, usedAt: null } });
      return true;
    });
    if (!claimed) throw new NotFoundError('Reset token is invalid or expired');
    await this.audit.record({
      tenantId: null,
      actorType: 'USER',
      actorId: row.userId,
      action: 'auth.password_reset',
    });
  }

  async changePassword(principal: UserPrincipal, input: ChangePasswordRequest): Promise<void> {
    const user = await this.requireUser(principal.userId);
    if (!(await this.passwords.verify(user.passwordHash, input.currentPassword))) {
      throw new UnauthenticatedError('Current password is wrong', 'CREDENTIALS_INVALID');
    }
    const passwordHash = await this.passwords.hash(input.newPassword);
    // Item 13: a new password makes the open reset links of the user invalid.
    await this.prisma.base.$transaction([
      this.prisma.base.user.update({ where: { id: user.id }, data: { passwordHash } }),
      this.prisma.base.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
    ]);
    await this.refreshTokens.revokeAllForUser(user.id);
    await this.audit.record({
      tenantId: principal.tenantId,
      actorType: 'USER',
      actorId: user.id,
      action: 'auth.password_changed',
    });
  }

  // ---------------------------------------------------------------------------
  // Current user
  // ---------------------------------------------------------------------------

  async me(principal: UserPrincipal): Promise<AuthUser> {
    const user = await this.requireUser(principal.userId);
    const shape = await this.sessionShape(user.id);
    if (!principal.impersonation) return this.toAuthUser(user, shape);
    // RN05 (wave 2): during an access with reason the session describes the tenant, not the platform.
    return this.toAuthUser(user, {
      ...shape,
      tenantId: principal.tenantId,
      permissions: [...principal.permissions].sort(),
    });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async requireUser(userId: string): Promise<User> {
    const user = await this.prisma.base.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthenticatedError('User no longer exists');
    return user;
  }

  /** Loads the memberships of the user (through `app.user_id`) and picks the active tenant: the first tenant membership. */
  private async sessionShape(userId: string): Promise<SessionShape> {
    const rows = (await this.prisma.forUser(userId).membership.findMany({
      where: { userId },
      include: { role: { include: { permissions: true } }, tenant: true },
      orderBy: { createdAt: 'asc' },
    })) as MembershipRow[];
    const tenantId = rows.find((row) => row.tenantId !== null)?.tenantId ?? null;
    const active = rows.filter((row) => row.tenantId === tenantId);
    const permissions = new Set<string>();
    for (const row of active) {
      // Custom tenant roles (future) carry their permissions in the database; system roles too, after the seed.
      const fromDb = row.role.permissions.map((p) => p.permission);
      for (const permission of fromDb.length > 0 ? fromDb : permissionsOf([row.role.key]))
        permissions.add(permission);
    }
    return {
      tenantId,
      roleIds: active.map((row) => row.roleId),
      permissions: [...permissions].sort(),
      memberships: rows.map((row) => ({
        tenantId: row.tenantId,
        tenantName: row.tenant?.name ?? null,
        plan: row.tenant?.plan ?? null,
        roleKey: row.role.key,
        roleScope: row.role.scope,
      })),
    };
  }

  private toAuthUser(user: User, shape: SessionShape): AuthUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      mfaEnabled: user.mfaEnabled,
      memberships: shape.memberships,
      permissions: shape.permissions,
      tenantId: shape.tenantId,
    };
  }

  private async issueSession(
    user: User,
    response: Response,
    shape?: SessionShape,
  ): Promise<TokenResponse> {
    const resolved = shape ?? (await this.sessionShape(user.id));
    const access = await this.tokens.signAccessToken(
      { sub: user.id, tenantId: resolved.tenantId, roleIds: resolved.roleIds },
      this.clock.now(),
    );
    const refresh = await this.refreshTokens.issue(user.id);
    this.setCookie(response, refresh.token, refresh.expiresAt);
    await this.audit.record({
      tenantId: resolved.tenantId,
      actorType: 'USER',
      actorId: user.id,
      action: 'auth.login',
    });
    return {
      accessToken: access.token,
      expiresIn: access.expiresIn,
      user: this.toAuthUser(user, resolved),
    };
  }

  private setCookie(response: Response, token: string, expiresAt: Date): void {
    response.cookie(REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: this.config.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/v1/auth',
      expires: expiresAt,
    });
  }

  private clearCookie(response: Response): void {
    response.clearCookie(REFRESH_COOKIE, {
      httpOnly: true,
      secure: this.config.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/v1/auth',
    });
  }
}
