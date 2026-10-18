import { Prisma } from '../generated/prisma/client';

/**
 * Model names that carry `tenantId`, read from the generated client (the `<Model>ScalarFieldEnum` objects).
 * A new tenant model is covered without a code change.
 */
export const TENANT_MODELS: ReadonlySet<string> = new Set(
  Object.values(Prisma.ModelName).filter((model) => {
    const scalarFields = (Prisma as unknown as Record<string, Record<string, string> | undefined>)[
      `${model}ScalarFieldEnum`
    ];
    return scalarFields !== undefined && 'tenantId' in scalarFields;
  }),
);

/** Delegate property names (`client`, `magicLink`, ...) of the tenant models. */
export const TENANT_DELEGATES: ReadonlySet<string> = new Set(
  [...TENANT_MODELS].map((model) => model.charAt(0).toLowerCase() + model.slice(1)),
);

export function isTenantModel(model: string | undefined): boolean {
  return model !== undefined && TENANT_MODELS.has(model);
}

/**
 * Models where `tenantId` is nullable: a NULL row belongs to the platform and every tenant can read it
 * (same rule as the RLS policy). The unit test checks this list against `schema.prisma`.
 */
export const PLATFORM_OR_TENANT_MODELS: ReadonlySet<string> = new Set([
  'Role',
  'Membership',
  'Exercise',
  'ExerciseMedia',
  'AnamnesisTemplate',
  'AuditLog',
  'IdempotencyKey',
]);

type AnyArgs = Record<string, unknown> | undefined;

const READ_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'updateMany',
  'updateManyAndReturn',
  'deleteMany',
  'update',
  'delete',
]);

function withTenantWhere(model: string, args: AnyArgs, tenantId: string): Record<string, unknown> {
  const base = args ?? {};
  const where = (base['where'] as Record<string, unknown> | undefined) ?? {};
  if (!PLATFORM_OR_TENANT_MODELS.has(model)) return { ...base, where: { ...where, tenantId } };
  // Platform-or-tenant model: an explicit `tenantId` filter (null or the tenant) stays; otherwise both are visible.
  if ('tenantId' in where)
    return { ...base, where: { ...where, tenantId: where['tenantId'] === null ? null : tenantId } };
  // The unique keys stay at the top level (findUnique, update, delete); the tenant filter joins the AND list.
  const existingAnd = where['AND'];
  const and = Array.isArray(existingAnd) ? existingAnd : existingAnd ? [existingAnd] : [];
  return {
    ...base,
    where: { ...where, AND: [...and, { OR: [{ tenantId }, { tenantId: null }] }] },
  };
}

function withTenantData(data: unknown, tenantId: string): unknown {
  if (Array.isArray(data))
    return data.map((row) => ({ ...(row as Record<string, unknown>), tenantId }));
  if (data && typeof data === 'object') return { ...(data as Record<string, unknown>), tenantId };
  return data;
}

/**
 * Pure rewrite of the query arguments of a tenant model: fills `tenantId` on create and adds `where.tenantId`
 * on reads, updates, and deletes. The database RLS is the second barrier; this is the first (section 5.1).
 */
export function applyTenantArgs(
  model: string,
  operation: string,
  args: AnyArgs,
  tenantId: string,
): AnyArgs {
  if (operation === 'create') {
    return { ...(args ?? {}), data: withTenantData(args?.['data'], tenantId) };
  }
  if (operation === 'createMany' || operation === 'createManyAndReturn') {
    return { ...(args ?? {}), data: withTenantData(args?.['data'], tenantId) };
  }
  if (operation === 'upsert') {
    const rewritten = withTenantWhere(model, args, tenantId);
    rewritten['create'] = withTenantData(args?.['create'], tenantId);
    return rewritten;
  }
  if (READ_OPERATIONS.has(operation)) {
    return withTenantWhere(model, args, tenantId);
  }
  return args;
}

/** Prisma client extension that applies `applyTenantArgs` to every operation of a tenant model. */
export function tenantArgsExtension(tenantId: string) {
  return Prisma.defineExtension({
    name: `tenant:${tenantId}`,
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          if (!isTenantModel(model)) return query(args);
          return query(applyTenantArgs(model, operation, args as AnyArgs, tenantId) as typeof args);
        },
      },
    },
  });
}
