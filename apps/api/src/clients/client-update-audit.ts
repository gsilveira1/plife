import type {
  ClientPaymentStatus,
  ClientStatus,
  UpdateClientRequest,
} from '@personallife/contracts';

/**
 * Audit `reason` of `client.update`: lists the sensitive fields that actually changed
 * (`status:<new>` and `paymentStatus:<new>`, comma separated), or null when none did.
 * The payment status is audited because it gates WhatsApp delivery to the client.
 */
export function clientUpdateAuditReason(
  existing: { status: ClientStatus; paymentStatus: ClientPaymentStatus },
  input: Pick<UpdateClientRequest, 'status' | 'paymentStatus'>,
): string | null {
  const changes: string[] = [];
  if (input.status && input.status !== existing.status) changes.push(`status:${input.status}`);
  if (input.paymentStatus && input.paymentStatus !== existing.paymentStatus) {
    changes.push(`paymentStatus:${input.paymentStatus}`);
  }
  return changes.length > 0 ? changes.join(',') : null;
}
