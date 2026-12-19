import { Injectable } from '@nestjs/common';
import { hasPermission } from '@personallife/authz';
import { WhatsappPhoneNumber } from '@personallife/contracts';
import type {
  SendClientWhatsappMessageRequest,
  SendClientWhatsappMessageResponse,
  WhatsappBlockReason,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { tenantOf } from '../authz/principal';
import type { UserPrincipal } from '../authz/principal';
import { DomainError, NotFoundError } from '../common/errors/domain-error';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { ClientEligibilityPolicy } from './client-eligibility.policy';
import type { PortfolioClient } from './client-eligibility.policy';
import { EvolutionClient } from './evolution-client';
import { resolveWhatsappMessageText } from './message-text';
import { maskPhone, normalizeBrazilPhone } from './phone';
import { WhatsappEntitlementService } from './whatsapp-entitlement.service';
import { WhatsappSenderService } from './whatsapp-sender.service';

/** Sends a message from the number of the tenant to a client. */
@Injectable()
export class WhatsappMessageService {
  private readonly logger = getLogger('whatsapp-message');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlement: WhatsappEntitlementService,
    private readonly senders: WhatsappSenderService,
    private readonly channel: EvolutionClient,
    private readonly eligibility: ClientEligibilityPolicy,
  ) {}

  async sendToClient(
    user: UserPrincipal,
    clientId: string,
    input: SendClientWhatsappMessageRequest,
  ): Promise<SendClientWhatsappMessageResponse> {
    const tenantId = tenantOf(user);
    const client = await this.loadVisibleClient(user, tenantId, clientId);
    await this.entitlement.assertEnabled(tenantId);
    const { kind } = input;
    const text = resolveWhatsappMessageText({ ...input, clientName: client.name });
    const to = this.resolveRecipientPhone(client.phone, input.phone);
    await this.assertEligible(user, tenantId, client, to);

    const instance = await this.senders.requireConnected(tenantId);
    const sent = await this.channel.sendText(instance, to, text);
    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: user.userId,
      action: 'whatsapp.message.send',
      targetId: client.id,
      reason: kind,
    });
    return { ...sent, to, clientId: client.id, kind, text };
  }

  /** The client of the path is always in the check, also when `phone` replaces its number. */
  private async assertEligible(
    user: UserPrincipal,
    tenantId: string,
    client: PortfolioClient,
    to: string,
  ): Promise<void> {
    const owners = await this.findClientsByPhone(tenantId, to);
    // A phone in the request must belong to the portfolio too (`NOT_IN_PORTFOLIO`).
    const decision = this.eligibility.evaluate(owners.length === 0 ? [] : [...owners, client]);
    if (decision.eligible) return;
    await this.refuse(user, tenantId, client.id, to, decision.reason);
  }

  private async refuse(
    user: UserPrincipal,
    tenantId: string,
    clientId: string,
    to: string,
    reason: WhatsappBlockReason,
  ): Promise<never> {
    this.logger.warn({ tenantId, clientId, to: maskPhone(to), reason }, 'whatsapp send blocked');
    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: user.userId,
      action: 'whatsapp.message.blocked',
      targetId: clientId,
      reason,
    });
    throw new DomainError(
      'WHATSAPP_RECIPIENT_BLOCKED',
      422,
      'Recipient is not eligible to receive WhatsApp messages',
      { reason },
    );
  }

  /** A client that the user can read (all clients of the tenant, or the own clients). Else 404. */
  private async loadVisibleClient(user: UserPrincipal, tenantId: string, clientId: string) {
    const client = await this.prisma.forTenant(tenantId).client.findFirst({
      where: { id: clientId, deletedAt: null },
      select: {
        id: true,
        name: true,
        phone: true,
        trainerId: true,
        status: true,
        paymentStatus: true,
      },
    });
    const visible =
      client &&
      (hasPermission(user.permissions, 'client:read:tenant') || client.trainerId === user.userId);
    if (!visible) throw new NotFoundError('Client not found');
    return client;
  }

  private async findClientsByPhone(tenantId: string, phone: string): Promise<PortfolioClient[]> {
    const rows = await this.prisma.forTenant(tenantId).client.findMany({
      where: { deletedAt: null, phone: { not: null } },
      select: { id: true, status: true, paymentStatus: true, phone: true },
    });
    // The stored phone has no fixed format, so the comparison runs here and not in SQL.
    return rows.filter((row) => normalizeBrazilPhone(row.phone) === phone);
  }

  private resolveRecipientPhone(clientPhone: string | null, override?: string): string {
    const parsed = WhatsappPhoneNumber.safeParse(override ?? normalizeBrazilPhone(clientPhone));
    if (!parsed.success) {
      throw new DomainError(
        'WHATSAPP_CLIENT_PHONE_INVALID',
        422,
        'Client does not have a valid WhatsApp phone number in E.164 format',
      );
    }
    return parsed.data;
  }
}
