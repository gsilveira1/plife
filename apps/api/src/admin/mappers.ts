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

export function toExercise(row: ExerciseRow): Exercise {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    category: row.category,
    level: row.level,
    force: row.force,
    mechanic: row.mechanic,
    equipment: row.equipment,
    primaryMuscles: row.primaryMuscles,
    secondaryMuscles: row.secondaryMuscles,
    instructions: row.instructions,
    mediaUrl: row.mediaUrl,
    source: row.source,
    sourceId: row.sourceId,
    active: row.active,
    updatedAt: row.updatedAt.toISOString(),
  };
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
