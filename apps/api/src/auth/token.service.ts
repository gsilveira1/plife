import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { AccessTokenClaims, JWT_AUDIENCE, LinkSessionClaims } from '@personallife/contracts';
import type { LinkScope, LinkType } from '@personallife/contracts';
import { SignJWT, importPKCS8, importSPKI, jwtVerify } from 'jose';
import type { CryptoKey, JWTPayload } from 'jose';
import { z } from 'zod';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';

const ALG = 'RS256';

export type MfaPurpose = 'login' | 'setup';

const MfaClaims = z.object({ sub: z.uuid(), purpose: z.enum(['login', 'setup']) });

export interface AccessTokenInput {
  sub: string;
  tenantId: string | null;
  roleIds: string[];
  impersonation?: { auditId: string; reason: string; expiresAt: string };
}

export interface LinkSessionInput {
  linkId: string;
  linkVersion: number;
  tenantId: string;
  clientId: string;
  linkType: LinkType;
  scopes: LinkScope[];
}

/** RS256 JWTs with `jose` (section 7.5). Keys come from `JWT_PRIVATE_KEY` and `JWT_PUBLIC_KEY` (PEM). */
@Injectable()
export class TokenService implements OnModuleInit {
  private privateKey!: CryptoKey;
  private publicKey!: CryptoKey;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async onModuleInit(): Promise<void> {
    this.privateKey = await importPKCS8(this.config.JWT_PRIVATE_KEY, ALG);
    this.publicKey = await importSPKI(this.config.JWT_PUBLIC_KEY, ALG);
  }

  private async sign(
    payload: JWTPayload,
    audience: string,
    ttlSeconds: number,
    now: Date,
  ): Promise<string> {
    const iat = Math.floor(now.getTime() / 1000);
    return new SignJWT(payload)
      .setProtectedHeader({ alg: ALG, typ: 'JWT' })
      .setIssuedAt(iat)
      .setIssuer(this.config.JWT_ISSUER)
      .setAudience(audience)
      .setExpirationTime(iat + ttlSeconds)
      .sign(this.privateKey);
  }

  private async verify(token: string, audience: string): Promise<JWTPayload> {
    const { payload } = await jwtVerify(token, this.publicKey, {
      issuer: this.config.JWT_ISSUER,
      audience,
      algorithms: [ALG],
    });
    return payload;
  }

  /** `ttlSeconds` overrides the default lifetime (wave 2: the impersonation token lives 30 minutes, RN05). */
  async signAccessToken(
    input: AccessTokenInput,
    now = new Date(),
    ttlSeconds = this.config.ACCESS_TOKEN_TTL_SECONDS,
  ): Promise<{ token: string; expiresIn: number }> {
    const payload: JWTPayload = {
      sub: input.sub,
      tenantId: input.tenantId,
      roleIds: input.roleIds,
    };
    if (input.impersonation) payload['impersonation'] = input.impersonation;
    const token = await this.sign(payload, JWT_AUDIENCE.user, ttlSeconds, now);
    return { token, expiresIn: ttlSeconds };
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    return AccessTokenClaims.parse(await this.verify(token, JWT_AUDIENCE.user));
  }

  async signLinkSession(
    input: LinkSessionInput,
    now = new Date(),
  ): Promise<{ token: string; expiresAt: Date }> {
    const ttl = this.config.LINK_SESSION_TTL_DAYS * 24 * 60 * 60;
    const payload: JWTPayload = {
      sub: input.linkId,
      linkVersion: input.linkVersion,
      tenantId: input.tenantId,
      clientId: input.clientId,
      linkType: input.linkType,
      scopes: input.scopes,
    };
    const token = await this.sign(payload, JWT_AUDIENCE.link, ttl, now);
    return { token, expiresAt: new Date(Math.floor(now.getTime() / 1000) * 1000 + ttl * 1000) };
  }

  async verifyLinkSession(token: string): Promise<LinkSessionClaims> {
    return LinkSessionClaims.parse(await this.verify(token, JWT_AUDIENCE.link));
  }

  async signMfaToken(userId: string, purpose: MfaPurpose, now = new Date()): Promise<string> {
    return this.sign(
      { sub: userId, purpose },
      JWT_AUDIENCE.mfa,
      this.config.MFA_TOKEN_TTL_SECONDS,
      now,
    );
  }

  async verifyMfaToken(token: string): Promise<{ sub: string; purpose: MfaPurpose }> {
    return MfaClaims.parse(await this.verify(token, JWT_AUDIENCE.mfa));
  }
}
