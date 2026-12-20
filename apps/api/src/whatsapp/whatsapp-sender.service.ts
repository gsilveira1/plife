import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  ConnectWhatsappInstanceRequest,
  WhatsappConnectionDto,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { tenantOf } from '../authz/principal';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { ConflictError } from '../common/errors/domain-error';
import { randomToken, toBytes } from '../crypto/crypto.service';
import { TenantKeyService } from '../crypto/tenant-key.service';
import { Prisma } from '../generated/prisma/client';
import type { WhatsappSender } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { EvolutionClient } from './evolution-client';
import type { PairingCodes } from './evolution-client';
import { isReconnecting, nextSenderState } from './sender-state';
import type { ConnectionChange } from './sender-state';
import type { ChannelInstance } from './whatsapp-channel';
import { WhatsappEntitlementService } from './whatsapp-entitlement.service';

/** The tries to store a final close while other writers change the row. */
const WEBHOOK_ATTEMPTS = 3;

/** A connection event of the Evolution API. */
export type ConnectionEvent =
  { state: 'open' | 'connecting' } | { state: 'close'; reason: number | null };

const NO_CODES: PairingCodes = { qrCode: null, pairingCode: null };

const NEW_PAIRING = {
  status: 'created',
  phoneMasked: null,
  lastStatusReason: null,
  connectedAt: null,
  disconnectedAt: null,
} as const;

function tokenAad(tenantId: string, instanceName: string): string {
  return `whatsapp-sender:${tenantId}:${instanceName}`;
}

function connectionDto(sender: WhatsappSender, codes: PairingCodes = NO_CODES) {
  return { instanceId: sender.instanceName, status: sender.status, ...codes };
}

function notReady(): ConflictError {
  return new ConflictError('The WhatsApp number is not connected', 'WHATSAPP_INSTANCE_NOT_READY');
}

/** The WhatsApp number of a tenant: the pairing, the live state, and the changes from the webhook. */
@Injectable()
export class WhatsappSenderService {
  private readonly logger = getLogger('whatsapp-sender');

  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: TenantKeyService,
    private readonly audit: AuditService,
    private readonly evolution: EvolutionClient,
    private readonly entitlement: WhatsappEntitlementService,
    private readonly clock: Clock,
  ) {}

  /**
   * Starts a pairing. A connected number, or a number that the server connects again by itself, stays as it
   * is. All other cases make a new instance: the server ignores a change from QR code to pairing code in an
   * instance that already waits.
   */
  async connect(
    user: UserPrincipal,
    input: ConnectWhatsappInstanceRequest,
  ): Promise<WhatsappConnectionDto> {
    const tenantId = tenantOf(user);
    await this.entitlement.assertEnabled(tenantId);
    const current = await this.find(tenantId);
    if (current) {
      const live = await this.refresh(current);
      if (live.status === 'connected' || isReconnecting(live, this.clock.now())) {
        return connectionDto(live);
      }
      await this.evolution.deleteInstance(current.instanceName);
    }

    const { sender, instance } = await this.replaceInstance(tenantId, current);
    await this.evolution.createInstance(instance);
    const phone = input.method === 'pairing_code' ? input.phone : undefined;
    const codes = await this.evolution.connect(instance, phone);
    const connecting = await this.apply(sender, { state: 'connecting' });
    if (connecting.instanceName !== instance.instanceName) {
      // A parallel request replaced this instance before the server had it, so nobody else deletes it.
      await this.evolution.deleteInstance(instance.instanceName);
      throw new ConflictError('Another request started the pairing');
    }
    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: user.userId,
      action: 'whatsapp.instance.connect',
      targetId: sender.instanceName,
      reason: input.method,
    });
    return connectionDto(connecting, codes);
  }

  /** The live connection, with the current QR code or pairing code of a number that waits. */
  async getConnection(user: UserPrincipal): Promise<WhatsappConnectionDto> {
    const tenantId = tenantOf(user);
    const sender = await this.find(tenantId);
    if (!sender) throw notReady();
    await this.entitlement.assertEnabled(tenantId);
    const live = await this.refresh(sender);
    if (live.status !== 'connecting' || live.connectedAt) return connectionDto(live);
    return connectionDto(live, await this.evolution.connect(await this.instanceOf(live)));
  }

  /** The instance to send from. 409 when the number is not connected at this moment. */
  async requireConnected(tenantId: string): Promise<ChannelInstance> {
    const sender = await this.find(tenantId);
    if (!sender) throw notReady();
    const live = await this.refresh(sender);
    if (live.status !== 'connected') throw notReady();
    return this.instanceOf(live);
  }

  /**
   * Handles a webhook. False: no tenant has this instance (for example after a new pairing). The order of the
   * events can change in a retry, so only a close is a fact. All other events start a read of the live state.
   */
  async handleWebhook(instanceName: string, event: ConnectionEvent): Promise<boolean> {
    const [row] = await this.prisma.base.$queryRaw<
      { tenant_id: string | null }[]
    >`SELECT resolve_whatsapp_instance(${instanceName}::uuid) AS tenant_id`;
    if (!row?.tenant_id) return false;
    for (let attempt = 0; attempt < WEBHOOK_ATTEMPTS; attempt += 1) {
      const sender = await this.find(row.tenant_id);
      if (sender?.instanceName !== instanceName) return false;
      if (event.state !== 'close') {
        await this.refresh(sender);
        return true;
      }
      const applied = await this.apply(sender, event);
      if (applied.status === 'disconnected' || applied.status === 'banned') return true;
    }
    // 409: the Evolution API sends the event again.
    throw new ConflictError('The WhatsApp number changed during the webhook');
  }

  /** Reads the state from the server and stores a change. A webhook can be late or lost. */
  private async refresh(sender: WhatsappSender): Promise<WhatsappSender> {
    const instance = await this.instanceOf(sender);
    const state = await this.evolution.getState(instance);
    switch (state) {
      case 'open': {
        if (sender.status === 'connected' && sender.phoneMasked) return sender;
        return this.apply(sender, {
          state: 'open',
          phone: await this.evolution.getOwnerPhone(instance),
        });
      }
      case 'connecting':
        return this.apply(sender, { state: 'connecting' });
      case 'missing':
        return this.apply(sender, { state: 'close', reason: null });
      case 'close':
        if (sender.status === 'disconnected' || sender.status === 'banned') return sender;
        // A paired number is in `close` for a moment before each new attempt. Only the webhook gives a
        // final close of a paired number. For a number that is not paired, the QR code expired.
        return this.apply(
          sender,
          sender.connectedAt ? { state: 'connecting' } : { state: 'close', reason: null },
        );
    }
  }

  /**
   * Stores a change. When a different writer changed the row after the read of `sender`, the change is stale:
   * the method stores nothing and returns the row of the other writer.
   */
  private async apply(sender: WhatsappSender, change: ConnectionChange): Promise<WhatsappSender> {
    const next = nextSenderState(sender, change, this.clock.now());
    const changed = (Object.keys(next) as (keyof typeof next)[]).some(
      (key) => next[key]?.valueOf() !== sender[key]?.valueOf(),
    );
    if (!changed) return sender;
    const db = this.prisma.forTenant(sender.tenantId);
    const [stored] = await db.whatsappSender.updateManyAndReturn({
      where: { id: sender.id, instanceName: sender.instanceName, updatedAt: sender.updatedAt },
      data: next,
    });
    if (!stored) return db.whatsappSender.findUniqueOrThrow({ where: { id: sender.id } });
    if (next.status !== sender.status) {
      const context = {
        tenantId: sender.tenantId,
        senderId: sender.id,
        from: sender.status,
        to: next.status,
        statusReason: next.lastStatusReason,
      };
      if (change.state === 'close' && sender.connectedAt) {
        this.logger.warn({ ...context, alert: 'whatsapp.number_down' }, 'whatsapp number is down');
      } else {
        this.logger.info(context, 'whatsapp number status changed');
      }
    }
    return stored;
  }

  /** Stores a new instance name and token. 409 when a parallel request replaced the instance first. */
  private async replaceInstance(
    tenantId: string,
    current: WhatsappSender | null,
  ): Promise<{ sender: WhatsappSender; instance: ChannelInstance }> {
    const instance: ChannelInstance = { instanceName: randomUUID(), token: randomToken() };
    const sender = await this.prisma
      .forTenant(tenantId)
      .$transaction(async (tx) => {
        const encrypted = await this.keys.encrypt(
          tx,
          tenantId,
          Buffer.from(instance.token, 'utf8'),
          tokenAad(tenantId, instance.instanceName),
        );
        const data = {
          ...NEW_PAIRING,
          instanceName: instance.instanceName,
          tokenCiphertext: toBytes(encrypted.ciphertext),
          keyVersion: encrypted.keyVersion,
        };
        if (!current) return tx.whatsappSender.create({ data: { tenantId, ...data } });
        const [updated] = await tx.whatsappSender.updateManyAndReturn({
          where: { id: current.id, instanceName: current.instanceName },
          data,
        });
        return updated ?? null;
      })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          return null;
        }
        throw error;
      });
    if (!sender) throw new ConflictError('Another request started the pairing');
    return { sender, instance };
  }

  private find(tenantId: string): Promise<WhatsappSender | null> {
    return this.prisma.forTenant(tenantId).whatsappSender.findUnique({ where: { tenantId } });
  }

  private async instanceOf(sender: WhatsappSender): Promise<ChannelInstance> {
    const { tenantId, instanceName, tokenCiphertext } = sender;
    const token = await this.prisma
      .forTenant(tenantId)
      .$transaction((tx) =>
        this.keys.decrypt(
          tx,
          tenantId,
          Buffer.from(tokenCiphertext),
          tokenAad(tenantId, instanceName),
        ),
      );
    return { instanceName, token: token.toString('utf8') };
  }
}
