import type {
  AdminTenantMember,
  AdminUserDetail,
  AnamnesisTemplate,
  AuditEntry,
  Exercise,
} from '@personallife/contracts';
import type {
  AnamnesisTemplate as TemplateRow,
  AuditLog,
  Exercise as ExerciseRow,
  Membership,
  Role,
  User,
} from '../generated/prisma/client';
import { toExerciseDto } from '../exercises/exercise.mapper';

type MembershipWithRole = Membership & { role: Pick<Role, 'key' | 'scope'> };

export function toAdminUser(user: User & { memberships: MembershipWithRole[] }): AdminUserDetail {
  const tenantId = user.memberships.find((m) => m.tenantId !== null)?.tenantId ?? null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    mfaEnabled: user.mfaEnabled,
    roleKeys: [...new Set(user.memberships.map((m) => m.role.key))].sort(),
    tenantId,
    createdAt: user.createdAt.toISOString(),
    memberships: user.memberships
      .filter((m) => m.tenantId === null)
      .map((m) => ({ id: m.id, roleKey: m.role.key, createdAt: m.createdAt.toISOString() })),
  };
}

export function toTenantMember(
  user: Pick<User, 'id' | 'email' | 'name' | 'mfaEnabled'>,
  memberships: MembershipWithRole[],
): AdminTenantMember {
  const first = memberships.reduce<Date | null>(
    (min, m) => (min === null || m.createdAt < min ? m.createdAt : min),
    null,
  );
  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    mfaEnabled: user.mfaEnabled,
    roleKeys: [...new Set(memberships.map((m) => m.role.key))].sort(),
    createdAt: (first ?? new Date(0)).toISOString(),
  };
}

/** The admin console uses the same exercise DTO as the tenant library. */
export function toExercise(row: ExerciseRow): Exercise {
  return toExerciseDto(row);
}

export function toAuditEntry(row: AuditLog): AuditEntry {
  return {
    id: row.id,
    tenantId: row.tenantId,
    actorType: row.actorType,
    actorId: row.actorId,
    action: row.action,
    targetId: row.targetId,
    reason: row.reason,
    traceId: row.traceId,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toTemplate(row: TemplateRow): AnamnesisTemplate {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    version: row.version,
    schema: row.schema as AnamnesisTemplate['schema'],
    createdAt: row.createdAt.toISOString(),
  };
}
