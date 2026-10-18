import { Inject, Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import { scopesOf } from '@personallife/authz';
import type {
  ConsentRequest,
  LinkCreated,
  LinkManifest,
  UnlockResponse,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { PolicyService } from '../authz/policies';
import type { LinkPrincipal, UserPrincipal } from '../authz/principal';
import { PIN_LOCK_POLICY, isLocked } from '../common/attempt-lock';
import type { LockState } from '../common/attempt-lock';
import { Clock } from '../common/clock';
import { PlatformConfigService } from '../common/platform-config.service';
import {
  DomainError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { sha256Hex } from '../crypto/crypto.service';
import { PasswordService } from '../crypto/password.service';
import type { Client, MagicLink } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantPrisma, TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { TokenService } from '../auth/token.service';
import { createAnamnesisLink } from './anamnesis-link';
import type { CreateAnamnesisLinkInput, CreatedLink } from './anamnesis-link';
import { hashLinkToken, linkUrl, newLinkToken } from './link-token';
import { toMagicLinkDto } from './magic-link.mapper';
import {
  firstNameOf,
  pinInvalidError,
  pinLockStateOf,
  pinLockedError,
  startsPinLock,
} from './pin-attempt';

const pinLockCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.pin.locks', {
    description: 'Clients locked after repeated PIN failures (RN15)',
  });
const pinFailureCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.pin.failures', { description: 'Wrong PIN attempts' });

const LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;

type LinkWithClient = MagicLink & { client: Client };

/** Magic links core (RN13 to RN20). */
@Injectable()
export class MagicLinksService {
  private readonly logger = getLogger('magic-links');

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly policies: PolicyService,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly platformConfig: PlatformConfigService,
  ) {}

  // ---------------------------------------------------------------------------
  // Trainer routes
  // ---------------------------------------------------------------------------

  /** Creates or regenerates the CLIENT link (RN17, RN18): the previous valid link is revoked in the same transaction. */
  async createClientLink(user: UserPrincipal, clientId: string): Promise<LinkCreated> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientWrite(user, client);
    const { token, tokenHash } = newLinkToken();
    const now = this.clock.now();
    const row = await db.$transaction(async (tx) => {
      await tx.magicLink.updateMany({
        where: { clientId, type: 'CLIENT', revokedAt: null },
        data: { revokedAt: now, version: { increment: 1 } },
      });
      const created = await tx.magicLink.create({
        data: { tenantId, clientId, type: 'CLIENT', tokenHash, createdById: user.userId },
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'link.create',
          targetId: created.id,
        },
        tx,
      );
      return created;
    });
    return { link: toMagicLinkDto(row), url: linkUrl(this.config.PUBLIC_WEB_URL, token) };
  }

  async revoke(user: UserPrincipal, linkId: string): Promise<void> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const link = await db.magicLink.findUnique({
      where: { id: linkId },
      include: { client: { select: { trainerId: true } } },
    });
    if (!link) throw new NotFoundError('Link not found');
    this.policies.requireClientWrite(user, link.client);
    if (link.revokedAt) return;
    await db.$transaction(async (tx) => {
      await tx.magicLink.update({
        where: { id: linkId },
        data: { revokedAt: this.clock.now(), version: { increment: 1 } },
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'link.revoke',
          targetId: linkId,
        },
        tx,
      );
    });
  }

  /** Sets the PIN of the client (RN14): argon2id, counters reset, every valid link gets a new version (sessions end). */
  async setPin(user: UserPrincipal, clientId: string, pin: string): Promise<void> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientWrite(user, client);
    const pinHash = await this.passwords.hash(pin);
    await db.$transaction(async (tx) => {
      await tx.client.update({
        where: { id: clientId },
        data: { pinHash, pinFailedAttempts: 0, pinLockedUntil: null },
      });
      await tx.magicLink.updateMany({
        where: { clientId, revokedAt: null },
        data: { version: { increment: 1 } },
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'client.pin.reset',
          targetId: clientId,
        },
        tx,
      );
    });
  }

  /**
   * Wave 2 entry point (clients): revokes every valid link of a client inside the caller transaction (RN17).
   * Used by the soft delete of a client. Returns the number of revoked links.
   */
  async revokeClientLinks(
    tx: TenantTx,
    input: { tenantId: string; clientId: string; actorId: string; now: Date },
  ): Promise<number> {
    const links = await tx.magicLink.findMany({
      where: { clientId: input.clientId, revokedAt: null },
      select: { id: true },
    });
    if (links.length === 0) return 0;
    await tx.magicLink.updateMany({
      where: { clientId: input.clientId, revokedAt: null },
      data: { revokedAt: input.now, version: { increment: 1 } },
    });
    for (const link of links) {
      await this.audit.record(
        {
          tenantId: input.tenantId,
          actorType: 'USER',
          actorId: input.actorId,
          action: 'link.revoke',
          targetId: link.id,
        },
        tx,
      );
    }
    return links.length;
  }

  /** Wave 2 entry point: creates the ANAMNESIS link inside the caller transaction. */
  createAnamnesisLink(
    tx: TenantTx,
    input: Omit<CreateAnamnesisLinkInput, 'publicWebUrl'>,
  ): Promise<CreatedLink> {
    return createAnamnesisLink(tx, { ...input, publicWebUrl: this.config.PUBLIC_WEB_URL });
  }

  // ---------------------------------------------------------------------------
  // Public unlock (token + PIN, RN14 and RN15)
  // ---------------------------------------------------------------------------

  /**
   * The order of the checks is part of the security rules: link, PIN set, lock, atomic reserve of one
   * attempt, PIN verify. Each refusal before the verify burns one hash of the PIN (equal timing).
   */
  async unlock(token: string, pin: string): Promise<UnlockResponse> {
    const now = this.clock.now();
    const { db, link } = await this.findUnlockLink(token, pin);
    this.assertLinkUsable(link, link.client, now);
    const client = link.client;
    const pinHash = await this.requireUnlockablePin(client, pin, now);
    const reserved = await this.reserveOrRefuse(db, client.id, pin, now);
    if (!(await this.passwords.verify(pinHash, pin))) {
      return this.refuseWrongPin(link, reserved, now);
    }
    const scopes = scopesOf(link.type);
    const session = await this.openLinkSession(db, link, scopes, now);
    const trainer = await this.prisma.base.user.findUnique({
      where: { id: client.trainerId },
      select: { name: true },
    });
    return {
      sessionToken: session.token,
      expiresAt: session.expiresAt.toISOString(),
      linkType: link.type,
      scopes,
      client: { firstName: firstNameOf(client.name), modality: client.modality },
      consentRequired: !(await this.hasCurrentConsent(client)),
      trainerName: trainer?.name ?? '',
    };
  }

  /** Burns one hash of the PIN, then throws: a refusal takes the same time as a PIN verify. */
  private async burnAndRefuse(pin: string, error: DomainError): Promise<never> {
    await this.passwords.burn(pin);
    throw error;
  }

  /** Resolves the token to its link and client. An unknown token is `LINK_INVALID`. */
  private async findUnlockLink(
    token: string,
    pin: string,
  ): Promise<{ db: TenantPrisma; link: LinkWithClient }> {
    const tokenHash = hashLinkToken(token);
    const resolved = await this.prisma.base.$queryRaw<
      { link_id: string; tenant_id: string }[]
    >`SELECT link_id, tenant_id FROM resolve_magic_link(${tokenHash})`;
    const found = resolved[0];
    if (!found) {
      return this.burnAndRefuse(pin, new UnauthenticatedError('Link is invalid', 'LINK_INVALID'));
    }
    const db = this.prisma.forTenant(found.tenant_id);
    const link = await db.magicLink.findUnique({
      where: { id: found.link_id },
      include: { client: true },
    });
    if (!link || link.tokenHash !== tokenHash) {
      return this.burnAndRefuse(pin, new UnauthenticatedError('Link is invalid', 'LINK_INVALID'));
    }
    return { db, link };
  }

  /** Returns the PIN hash. Refuses a client without a PIN (409) or with an active lock (429). */
  private async requireUnlockablePin(client: Client, pin: string, now: Date): Promise<string> {
    if (!client.pinHash) {
      return this.burnAndRefuse(
        pin,
        new DomainError('PIN_NOT_SET', 409, 'The trainer has not set a PIN for this client'),
      );
    }
    if (isLocked(pinLockStateOf(client), now)) {
      return this.burnAndRefuse(pin, pinLockedError(client.pinLockedUntil, now));
    }
    return client.pinHash;
  }

  /** Reserves one attempt before the verify. A concurrent lock gives 429 with the fresh lock time. */
  private async reserveOrRefuse(
    db: TenantPrisma,
    clientId: string,
    pin: string,
    now: Date,
  ): Promise<LockState> {
    const reserved = await this.reservePinAttempt(db, clientId, now);
    if (reserved) return reserved;
    await this.passwords.burn(pin);
    const fresh = await db.client.findUniqueOrThrow({
      where: { id: clientId },
      select: { pinLockedUntil: true },
    });
    throw pinLockedError(fresh.pinLockedUntil, now);
  }

  /** A wrong PIN: 401 with the attempts that remain, or 429 when this attempt started the lock. */
  private async refuseWrongPin(
    link: LinkWithClient,
    reserved: LockState,
    now: Date,
  ): Promise<never> {
    pinFailureCounter.add(1, { 'link.type': link.type });
    if (!startsPinLock(reserved, now)) throw pinInvalidError(reserved.failedAttempts);
    pinLockCounter.add(1, { 'link.type': link.type });
    await this.audit.record({
      tenantId: link.tenantId,
      actorType: 'MAGIC_LINK',
      actorId: link.id,
      action: 'link.pin_locked',
      targetId: link.client.id,
    });
    this.logger.warn(
      { tenantId: link.tenantId, clientId: link.client.id, linkType: link.type },
      'client PIN locked after repeated failures (RN15)',
    );
    throw pinLockedError(reserved.lockedUntil, now);
  }

  /** Signs the 30-day link session (bound to the link version), then resets the counter in one transaction. */
  private async openLinkSession(
    db: TenantPrisma,
    link: LinkWithClient,
    scopes: ReturnType<typeof scopesOf>,
    now: Date,
  ): Promise<{ token: string; expiresAt: Date }> {
    const clientId = link.client.id;
    const session = await this.tokens.signLinkSession(
      {
        linkId: link.id,
        linkVersion: link.version,
        tenantId: link.tenantId,
        clientId,
        linkType: link.type,
        scopes,
      },
      now,
    );
    await db.$transaction(async (tx) => {
      await tx.client.update({
        where: { id: clientId },
        data: { pinFailedAttempts: 0, pinLockedUntil: null },
      });
      await tx.magicLink.update({ where: { id: link.id }, data: { lastUsedAt: now } });
      await this.audit.record(
        {
          tenantId: link.tenantId,
          actorType: 'MAGIC_LINK',
          actorId: link.id,
          action: 'link.unlock',
          targetId: clientId,
        },
        tx,
      );
    });
    return session;
  }

  /** Atomic reserve of one PIN attempt. Returns null when the client is locked. */
  private async reservePinAttempt(
    db: TenantTx,
    clientId: string,
    now: Date,
  ): Promise<{ failedAttempts: number; lockedUntil: Date | null } | null> {
    const lockUntil = new Date(now.getTime() + PIN_LOCK_POLICY.lockMs);
    const rows = await db.$queryRaw<{ pinFailedAttempts: number; pinLockedUntil: Date | null }[]>`
      UPDATE "clients"
      SET "pinFailedAttempts" = CASE WHEN "pinLockedUntil" IS NOT NULL THEN 1 ELSE "pinFailedAttempts" + 1 END,
          "pinLockedUntil" = CASE
            WHEN (CASE WHEN "pinLockedUntil" IS NOT NULL THEN 1 ELSE "pinFailedAttempts" + 1 END) >= ${PIN_LOCK_POLICY.maxFailures}
            THEN ${lockUntil}::timestamptz ELSE NULL END,
          "updatedAt" = ${now}::timestamptz
      WHERE id = ${clientId}::uuid AND ("pinLockedUntil" IS NULL OR "pinLockedUntil" <= ${now}::timestamptz)
      RETURNING "pinFailedAttempts", "pinLockedUntil"`;
    const row = rows[0];
    if (!row) return null;
    return { failedAttempts: row.pinFailedAttempts, lockedUntil: row.pinLockedUntil };
  }

  // ---------------------------------------------------------------------------
  // Link session routes
  // ---------------------------------------------------------------------------

  /** Validates a link session on every request (section 7.5): revoked, version, expiry, client status. */
  async loadSession(claims: {
    sub: string;
    linkVersion: number;
    tenantId: string;
    clientId: string;
  }): Promise<LinkPrincipal> {
    const now = this.clock.now();
    // One transaction for the read and the optional `lastUsedAt` write: one connection for each request (A4).
    const link = await this.prisma.forTenant(claims.tenantId).$transaction(async (tx) => {
      const row = await tx.magicLink.findUnique({
        where: { id: claims.sub },
        include: { client: true },
      });
      if (!row || row.clientId !== claims.clientId)
        throw new UnauthenticatedError('Link is invalid', 'LINK_INVALID');
      this.assertLinkUsable(row, row.client, now);
      if (row.version !== claims.linkVersion)
        throw new UnauthenticatedError('Link session is no longer valid', 'LINK_REVOKED');
      if (
        !row.lastUsedAt ||
        now.getTime() - row.lastUsedAt.getTime() > LAST_USED_WRITE_INTERVAL_MS
      ) {
        await tx.magicLink.update({ where: { id: row.id }, data: { lastUsedAt: now } });
      }
      return row;
    });
    return {
      kind: 'link',
      linkId: link.id,
      linkVersion: link.version,
      tenantId: link.tenantId,
      clientId: link.clientId,
      linkType: link.type,
      anamnesisId: link.anamnesisId,
      scopes: scopesOf(link.type),
      consentGiven: await this.hasCurrentConsent(link.client),
    };
  }

  /** RN20: records the consent and caches it on the client. */
  async consent(
    principal: LinkPrincipal,
    input: ConsentRequest,
    ip: string | undefined,
  ): Promise<void> {
    const db = this.prisma.forTenant(principal.tenantId);
    const now = this.clock.now();
    await db.$transaction(async (tx) => {
      await tx.consent.create({
        data: {
          tenantId: principal.tenantId,
          clientId: principal.clientId,
          linkId: principal.linkId,
          termsVersion: input.termsVersion,
          healthDataConsent: input.healthDataConsent,
          acceptedAt: now,
          ipHash: ip ? sha256Hex(ip) : null,
        },
      });
      await tx.client.update({
        where: { id: principal.clientId },
        data: { consentAt: now, consentTermsVersion: input.termsVersion },
      });
      await this.audit.record(
        {
          tenantId: principal.tenantId,
          actorType: 'MAGIC_LINK',
          actorId: principal.linkId,
          action: 'consent.accept',
          targetId: principal.clientId,
          reason: `terms:${input.termsVersion}`,
        },
        tx,
      );
    });
  }

  /**
   * Manifest for the installed page (section 6.4). The PWA sends the plain URL token in `X-Link-Token`;
   * the API checks that it belongs to the session, so the manifest never points to a different link.
   */
  async manifest(principal: LinkPrincipal, plainToken: string | undefined): Promise<LinkManifest> {
    if (!plainToken) throw new ForbiddenError('X-Link-Token header is required');
    const db = this.prisma.forTenant(principal.tenantId);
    const link = await db.magicLink.findUnique({
      where: { id: principal.linkId },
      select: { tokenHash: true, client: { select: { name: true } } },
    });
    if (!link || link.tokenHash !== hashLinkToken(plainToken))
      throw new ForbiddenError('Token does not belong to this session');
    const base = new URL(this.config.PUBLIC_WEB_URL);
    const path = `/l/${plainToken}`;
    const firstName = link.client.name.trim().split(/\s+/)[0] ?? 'Treino';
    return {
      name: `PersonalLife - ${firstName}`,
      short_name: 'Treino',
      start_url: path,
      scope: path,
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: '#0f766e',
      icons: [
        {
          src: `${base.origin}/icons/icon-192.png`,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `${base.origin}/icons/icon-512.png`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any maskable',
        },
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private requireTenant(user: UserPrincipal): string {
    if (!user.tenantId) throw new ForbiddenError('No active tenant');
    return user.tenantId;
  }

  private async requireClient(db: TenantTx, clientId: string): Promise<Client> {
    const client = await db.client.findUnique({ where: { id: clientId } });
    if (!client || client.deletedAt) throw new NotFoundError('Client not found');
    return client;
  }

  private assertLinkUsable(link: MagicLink, client: Client, now: Date): void {
    if (link.revokedAt) throw new DomainError('LINK_REVOKED', 410, 'Link was revoked');
    if (link.expiresAt && link.expiresAt.getTime() <= now.getTime())
      throw new DomainError('LINK_EXPIRED', 410, 'Link expired');
    if (client.deletedAt || client.status !== 'ACTIVE')
      throw new DomainError('LINK_REVOKED', 410, 'Link is no longer available');
  }

  private async hasCurrentConsent(client: Client): Promise<boolean> {
    if (!client.consentAt) return false;
    const { termsVersion } = await this.platformConfig.get();
    if (!termsVersion) return true;
    return client.consentTermsVersion === termsVersion;
  }
}
