import { Injectable } from '@nestjs/common';
import type {
  AppendSetsRequest,
  CursorQuery,
  FinishSessionRequest,
  LinkSheetResponse,
  ListSessionsQuery,
  ProgressQuery,
  ProgressResponse,
  SessionMode,
  SessionPage,
  SessionRecorder,
  SetLogInput,
  StartSessionRequest,
  TrainerDashboard,
  TrainingSession,
} from '@personallife/contracts';
import { PolicyService } from '../authz/policies';
import type { LinkPrincipal, UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { PlatformConfigService } from '../common/platform-config.service';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../common/errors/domain-error';
import { Prisma } from '../generated/prisma/client';
import type { Client } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantPrisma, TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { decodeSessionCursor, encodeSessionCursor } from './domain/cursor';
import {
  daysBefore,
  INACTIVE_AFTER_DAYS,
  INACTIVE_LIST_LIMIT,
  SESSIONS_WINDOW_DAYS,
} from './domain/dashboard';
import type { InactiveClientRow } from './domain/dashboard';
import { aggregateProgress } from './domain/progress';
import type { ProgressSetRow } from './domain/progress';
import {
  assertSessionAllowed,
  modalityAt,
  nextWorkoutIdOf,
  sessionFinishedAt,
  sheetAcceptsSessionAt,
  workoutOfSheet,
} from './domain/session-rules';
import { SheetReadRepository } from './sheet-read.repository';
import type { SheetRow } from './sheet-read.repository';
import {
  SESSION_INCLUDE,
  SESSION_SUMMARY_INCLUDE,
  toRecentSessionDto,
  toSessionDto,
} from './training-logs.mapper';
import type { SessionWithSets } from './training-logs.mapper';

const RECENT_SESSIONS = 10;

export interface StartResult {
  session: TrainingSession;
  /** False when the session id already existed (idempotent replay). */
  created: boolean;
}

interface StartCommand {
  clientId: string;
  input: StartSessionRequest;
  recordedBy: SessionRecorder;
  recordedById: string;
  defaultMode: SessionMode;
}

/** The checked values of a new session (the output of `planSession`). */
interface SessionPlan {
  sheetId: string;
  workoutId: string;
  startedAt: Date;
  finishedAt: Date | null;
  mode: SessionMode;
}

/** Sessions and sets (RN21, RN22, RN25), the client history, the progress, and the trainer dashboard. */
@Injectable()
export class TrainingLogsService {
  private readonly logger = getLogger('training-logs');

  constructor(
    private readonly prisma: PrismaService,
    private readonly sheets: SheetReadRepository,
    private readonly policies: PolicyService,
    private readonly clock: Clock,
    private readonly platformConfig: PlatformConfigService,
  ) {}

  // ---------------------------------------------------------------------------
  // Client link
  // ---------------------------------------------------------------------------

  /**
   * `GET /link/sheet`: the active sheet, the workout of the day (RN21), the open session (RN22).
   * All the reads run in one transaction: one connection and one `set_config` (review finding A4).
   */
  linkSheet(principal: LinkPrincipal): Promise<LinkSheetResponse> {
    const clientId = principal.clientId;
    return this.prisma.forTenant(principal.tenantId).$transaction(async (tx) => {
      const sheet = await this.sheets.activeSheetOf(tx, clientId);
      let nextWorkoutId: string | null = null;
      let openSession: LinkSheetResponse['openSession'] = null;
      if (sheet) {
        const lastFinished = await tx.trainingSession.findFirst({
          where: { clientId, sheetId: sheet.id, finishedAt: { not: null } },
          orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
          select: { workoutId: true },
        });
        nextWorkoutId = nextWorkoutIdOf(sheet.workouts, lastFinished?.workoutId ?? null);
        const open = await tx.trainingSession.findFirst({
          where: { clientId, sheetId: sheet.id, finishedAt: null },
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
          include: SESSION_SUMMARY_INCLUDE,
        });
        openSession = open ? toRecentSessionDto(open) : null;
      }
      const recent = await tx.trainingSession.findMany({
        where: { clientId },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: RECENT_SESSIONS,
        include: SESSION_SUMMARY_INCLUDE,
      });
      const entitlements = await tx.clientEntitlement.findMany({
        where: { clientId },
        select: { feature: true, enabled: true },
      });
      const enabled = (feature: 'POSTURE_ASSESSMENT' | 'SKINFOLD_ASSESSMENT') =>
        entitlements.some((e) => e.feature === feature && e.enabled);
      return {
        sheet,
        nextWorkoutId,
        openSession,
        recentSessions: recent.map(toRecentSessionDto),
        entitlements: {
          POSTURE_ASSESSMENT: enabled('POSTURE_ASSESSMENT'),
          SKINFOLD_ASSESSMENT: enabled('SKINFOLD_ASSESSMENT'),
        },
      };
    });
  }

  /** `POST /link/sessions`: the client starts a session (RN25: recorded by the link, SELF_GUIDED by default). */
  startFromLink(principal: LinkPrincipal, input: StartSessionRequest): Promise<StartResult> {
    return this.startSession(this.prisma.forTenant(principal.tenantId), {
      clientId: principal.clientId,
      input,
      recordedBy: 'CLIENT_LINK',
      recordedById: principal.linkId,
      defaultMode: 'SELF_GUIDED',
    });
  }

  appendSetsFromLink(
    principal: LinkPrincipal,
    sessionId: string,
    input: AppendSetsRequest,
  ): Promise<TrainingSession> {
    return this.appendSets(
      this.prisma.forTenant(principal.tenantId),
      principal.clientId,
      sessionId,
      input.sets,
    );
  }

  finishFromLink(
    principal: LinkPrincipal,
    sessionId: string,
    input: FinishSessionRequest,
  ): Promise<TrainingSession> {
    return this.finish(
      this.prisma.forTenant(principal.tenantId),
      principal.clientId,
      sessionId,
      input,
    );
  }

  /** `GET /link/history`: every session of the client, newest first. */
  linkHistory(principal: LinkPrincipal, query: CursorQuery): Promise<SessionPage> {
    return this.page(
      this.prisma.forTenant(principal.tenantId),
      { clientId: principal.clientId },
      query,
    );
  }

  // ---------------------------------------------------------------------------
  // Trainer
  // ---------------------------------------------------------------------------

  /** `POST /clients/:id/sessions`: an in-person session recorded by the trainer (RN25). */
  async startFromTrainer(
    user: UserPrincipal,
    clientId: string,
    input: StartSessionRequest,
  ): Promise<StartResult> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const client = await this.requireClient(db, clientId);
    // S8: a new session is a write on the client. Thus the write policy applies.
    this.policies.requireClientWrite(user, client);
    return this.startSession(db, {
      clientId,
      input,
      recordedBy: 'TRAINER',
      recordedById: user.userId,
      defaultMode: 'IN_PERSON',
    });
  }

  async listSessions(
    user: UserPrincipal,
    clientId: string,
    query: ListSessionsQuery,
  ): Promise<SessionPage> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientRead(user, client);
    const where: Prisma.TrainingSessionWhereInput = { clientId };
    if (query.sheetId) where.sheetId = query.sheetId;
    if (query.from || query.to) {
      where.startedAt = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(query.to) } : {}),
      };
    }
    return this.page(db, where, query);
  }

  /** `GET /clients/:id/progress?exerciseId=`: one point for each finished session (best load, volume). */
  async progress(
    user: UserPrincipal,
    clientId: string,
    query: ProgressQuery,
  ): Promise<ProgressResponse> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientRead(user, client);
    const from = query.from ? new Date(query.from) : null;
    const to = query.to ? new Date(query.to) : null;
    // Tenant-scoped raw query: the set rows of the finished sessions of this client and exercise.
    const rows = await db.$queryRaw<ProgressSetRow[]>`
      SELECT s."id" AS "sessionId",
             COALESCE(s."finishedAt", s."startedAt") AS "date",
             l."reps" AS "reps",
             l."loadKg"::float8 AS "loadKg",
             l."done" AS "done"
      FROM "set_logs" l
      JOIN "training_sessions" s ON s."id" = l."sessionId"
      WHERE s."clientId" = ${clientId}::uuid
        AND l."exerciseId" = ${query.exerciseId}::uuid
        AND s."finishedAt" IS NOT NULL
        AND (${from}::timestamptz IS NULL OR s."startedAt" >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR s."startedAt" <= ${to}::timestamptz)
      ORDER BY "date" ASC, l."loggedAt" ASC`;
    return { exerciseId: query.exerciseId, points: aggregateProgress(rows) };
  }

  /**
   * `GET /dashboard`: the numbers of the trainer (or of the tenant with `client:read:tenant`).
   * Review findings A4 and A9: one transaction with sequential aggregate queries (one connection),
   * relation filters instead of `IN` lists, and a database limit on the list of inactive clients.
   */
  async dashboard(user: UserPrincipal): Promise<TrainerDashboard> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const now = this.clock.now();
    const trainerId = this.policies.has(user, 'client:read:tenant') ? null : user.userId;
    const scope: Prisma.ClientWhereInput = {
      deletedAt: null,
      ...(trainerId ? { trainerId } : {}),
    };
    const activeScope: Prisma.ClientWhereInput = { ...scope, status: 'ACTIVE' };
    const since = daysBefore(now, SESSIONS_WINDOW_DAYS);
    const inactiveSince = daysBefore(now, INACTIVE_AFTER_DAYS);

    const numbers = await db.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { plan: true },
      });
      const byStatus = await tx.client.groupBy({
        by: ['status'],
        where: scope,
        _count: { _all: true },
      });
      const sessionsLast7Days = await tx.trainingSession.count({
        where: { startedAt: { gte: since }, client: scope },
      });
      const pendingAnamneses = await tx.anamnesis.count({
        where: { status: 'PENDING', client: scope },
      });
      const clientsWithoutActiveSheet = await tx.client.count({
        where: { ...activeScope, sheets: { none: { status: 'ACTIVE' } } },
      });
      // Tenant-scoped raw query (RLS): the active clients without a session since the threshold,
      // the clients without any session first, then the oldest last session.
      const inactive = await tx.$queryRaw<InactiveClientRow[]>`
        SELECT c."id" AS "clientId", c."name" AS "name", MAX(s."startedAt") AS "lastSessionAt"
        FROM "clients" c
        LEFT JOIN "training_sessions" s ON s."clientId" = c."id"
        WHERE c."tenantId" = ${tenantId}::uuid
          AND c."deletedAt" IS NULL
          AND c."status" = 'ACTIVE'
          AND (${trainerId}::uuid IS NULL OR c."trainerId" = ${trainerId}::uuid)
        GROUP BY c."id", c."name"
        HAVING MAX(s."startedAt") IS NULL OR MAX(s."startedAt") <= ${inactiveSince}::timestamptz
        ORDER BY MAX(s."startedAt") ASC NULLS FIRST, c."id" ASC
        LIMIT ${INACTIVE_LIST_LIMIT}`;
      return {
        tenant,
        byStatus,
        sessionsLast7Days,
        pendingAnamneses,
        clientsWithoutActiveSheet,
        inactive,
      };
    });

    const countOf = (status: 'ACTIVE' | 'INACTIVE') =>
      numbers.byStatus.find((row) => row.status === status)?._count._all ?? 0;
    return {
      activeClients: countOf('ACTIVE'),
      inactiveClients: countOf('INACTIVE'),
      planLimit: await this.platformConfig.planLimitOf(numbers.tenant?.plan ?? 'FREE'),
      sessionsLast7Days: numbers.sessionsLast7Days,
      pendingAnamneses: numbers.pendingAnamneses,
      clientsWithoutActiveSheet: numbers.clientsWithoutActiveSheet,
      clientsInactiveFor14Days: numbers.inactive.map((row) => ({
        clientId: row.clientId,
        name: row.name,
        lastSessionAt: row.lastSessionAt ? row.lastSessionAt.toISOString() : null,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Shared rules
  // ---------------------------------------------------------------------------

  /** Idempotent start (RN25): a known session id returns the stored session; a race on the id too. */
  private async startSession(db: TenantPrisma, command: StartCommand): Promise<StartResult> {
    const { clientId, input } = command;
    const existing = await db.trainingSession.findUnique({
      where: { id: input.id },
      include: SESSION_INCLUDE,
    });
    if (existing) return { session: this.sessionOfClient(existing, clientId), created: false };

    const plan = await this.planSession(db, command);
    try {
      return await this.insertSession(db, command, plan);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.replayConcurrentStart(db, input.id, clientId);
      }
      throw error;
    }
  }

  /** Checks the sheet, the workout, the modality (RN25), the sets, and the times of a new session. */
  private async planSession(db: TenantPrisma, command: StartCommand): Promise<SessionPlan> {
    const { clientId, input, recordedBy } = command;
    const sheet = await this.sheets.sheetById(db, input.sheetId);
    if (!sheet || sheet.clientId !== clientId) throw new NotFoundError('Sheet not found');
    const startedAt = new Date(input.startedAt);
    if (!sheetAcceptsSessionAt(sheet, startedAt)) {
      throw new ConflictError(
        'The sheet was not active when the session started',
        'SHEET_NOT_ACTIVE',
      );
    }
    const workout = workoutOfSheet(sheet, input.workoutId);
    const mode = input.mode ?? command.defaultMode;
    const client = await this.requireClient(db, clientId);
    const history = await db.clientModalityChange.findMany({
      where: { clientId },
      select: { from: true, to: true, changedAt: true },
    });
    assertSessionAllowed(modalityAt(history, client.modality, startedAt), recordedBy, mode);
    this.assertSetsBelongToWorkout(sheet, workout.id, input.sets);
    const finishedAt = sessionFinishedAt(input.finishedAt, startedAt);
    return { sheetId: sheet.id, workoutId: workout.id, startedAt, finishedAt, mode };
  }

  /** Writes the session and its first sets in one transaction. */
  private async insertSession(
    db: TenantPrisma,
    command: StartCommand,
    plan: SessionPlan,
  ): Promise<StartResult> {
    const { clientId, input, recordedBy, recordedById } = command;
    const row = await db.$transaction(async (tx) => {
      await tx.trainingSession.create({
        data: {
          id: input.id,
          tenantId: db.tenantId,
          clientId,
          sheetId: plan.sheetId,
          workoutId: plan.workoutId,
          startedAt: plan.startedAt,
          finishedAt: plan.finishedAt,
          perceivedEffort: input.perceivedEffort ?? null,
          recordedBy,
          recordedById,
          mode: plan.mode,
        },
      });
      if (input.sets.length > 0) {
        await tx.setLog.createMany({
          data: input.sets.map((set) => this.toSetRow(db.tenantId, input.id, set)),
          skipDuplicates: true,
        });
      }
      return tx.trainingSession.findUniqueOrThrow({
        where: { id: input.id },
        include: SESSION_INCLUDE,
      });
    });
    this.logger.info(
      {
        tenantId: db.tenantId,
        sessionId: row.id,
        recordedBy,
        mode: plan.mode,
        sets: input.sets.length,
      },
      'training session started',
    );
    return { session: toSessionDto(row), created: true };
  }

  /** A concurrent request with the same id won the race: the session exists now. */
  private async replayConcurrentStart(
    db: TenantPrisma,
    sessionId: string,
    clientId: string,
  ): Promise<StartResult> {
    this.logger.warn({ tenantId: db.tenantId, sessionId }, 'session created concurrently');
    const row = await db.trainingSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: SESSION_INCLUDE,
    });
    return { session: this.sessionOfClient(row, clientId), created: false };
  }

  /**
   * RN22: sets are only added. A set id that already exists is ignored, never overwritten.
   * Review finding A13: the transaction locks the session row (`FOR UPDATE`) before it checks `finishedAt`.
   * A finish that is not committed makes this write wait, and then the check sees the finish.
   */
  private async appendSets(
    db: TenantPrisma,
    clientId: string,
    sessionId: string,
    sets: SetLogInput[],
  ): Promise<TrainingSession> {
    const row = await db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        { clientId: string; workoutId: string; finishedAt: Date | null }[]
      >`SELECT "clientId", "workoutId", "finishedAt" FROM "training_sessions"
        WHERE "id" = ${sessionId}::uuid FOR UPDATE`;
      const session = locked[0];
      if (!session || session.clientId !== clientId) throw new NotFoundError('Session not found');
      if (session.finishedAt) throw new ConflictError('Session is already finished');
      const items = await tx.workoutExercise.findMany({
        where: { workoutId: session.workoutId },
        select: { exerciseId: true },
      });
      this.assertExerciseIds(new Set(items.map((i) => i.exerciseId)), sets);
      await tx.setLog.createMany({
        data: sets.map((set) => this.toSetRow(db.tenantId, sessionId, set)),
        skipDuplicates: true,
      });
      return tx.trainingSession.findUniqueOrThrow({
        where: { id: sessionId },
        include: SESSION_INCLUDE,
      });
    });
    return toSessionDto(row);
  }

  /** Idempotent finish: a repeat with the same time returns the session; a different time is a conflict. */
  private async finish(
    db: TenantPrisma,
    clientId: string,
    sessionId: string,
    input: FinishSessionRequest,
  ): Promise<TrainingSession> {
    const session = await db.trainingSession.findUnique({
      where: { id: sessionId },
      include: SESSION_INCLUDE,
    });
    if (!session || session.clientId !== clientId) throw new NotFoundError('Session not found');
    const finishedAt = new Date(input.finishedAt);
    if (finishedAt.getTime() < session.startedAt.getTime()) {
      throw new ValidationError('finishedAt is before startedAt', [
        { path: 'finishedAt', message: 'Must be after startedAt' },
      ]);
    }
    if (session.finishedAt) {
      if (session.finishedAt.getTime() === finishedAt.getTime()) return toSessionDto(session);
      throw new ConflictError('Session is already finished with a different time');
    }
    const row = await db.trainingSession.update({
      where: { id: sessionId },
      data: { finishedAt, perceivedEffort: input.perceivedEffort ?? session.perceivedEffort },
      include: SESSION_INCLUDE,
    });
    this.logger.info({ tenantId: db.tenantId, sessionId }, 'training session finished');
    return toSessionDto(row);
  }

  private async page(
    db: TenantPrisma,
    where: Prisma.TrainingSessionWhereInput,
    query: CursorQuery,
  ): Promise<SessionPage> {
    const cursor = query.cursor ? decodeSessionCursor(query.cursor) : null;
    const rows = await db.trainingSession.findMany({
      where: cursor
        ? {
            AND: [
              where,
              {
                OR: [
                  { startedAt: { lt: cursor.startedAt } },
                  { startedAt: cursor.startedAt, id: { lt: cursor.id } },
                ],
              },
            ],
          }
        : where,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: SESSION_INCLUDE,
    });
    const items = rows.slice(0, query.limit);
    const last = items[items.length - 1];
    return {
      items: items.map(toSessionDto),
      nextCursor:
        rows.length > query.limit && last
          ? encodeSessionCursor({ startedAt: last.startedAt, id: last.id })
          : null,
    };
  }

  private sessionOfClient(row: SessionWithSets, clientId: string): TrainingSession {
    if (row.clientId !== clientId) {
      throw new ConflictError('Session id is already in use');
    }
    return toSessionDto(row);
  }

  private assertSetsBelongToWorkout(sheet: SheetRow, workoutId: string, sets: SetLogInput[]): void {
    const workout = sheet.workouts.find((w) => w.id === workoutId);
    const allowed = new Set((workout?.items ?? []).map((i) => i.exerciseId));
    this.assertExerciseIds(allowed, sets);
  }

  private assertExerciseIds(allowed: ReadonlySet<string>, sets: SetLogInput[]): void {
    const unknown = sets.filter((set) => !allowed.has(set.exerciseId));
    if (unknown.length > 0) {
      throw new ValidationError('A set references an exercise that is not in the workout', [
        { path: 'sets', message: `Unknown exercise ids: ${unknown.length}` },
      ]);
    }
  }

  private toSetRow(
    tenantId: string,
    sessionId: string,
    set: SetLogInput,
  ): Prisma.SetLogCreateManyInput {
    return {
      id: set.id,
      tenantId,
      sessionId,
      exerciseId: set.exerciseId,
      setNumber: set.setNumber,
      reps: set.reps ?? null,
      loadKg: set.loadKg === undefined ? null : new Prisma.Decimal(set.loadKg),
      done: set.done,
      loggedAt: new Date(set.loggedAt),
    };
  }

  private requireTenant(user: UserPrincipal): string {
    if (!user.tenantId) throw new ForbiddenError('No active tenant');
    return user.tenantId;
  }

  private async requireClient(db: TenantTx, clientId: string): Promise<Client> {
    const client = await db.client.findUnique({ where: { id: clientId } });
    if (!client || client.deletedAt) throw new NotFoundError('Client not found');
    return client;
  }
}
