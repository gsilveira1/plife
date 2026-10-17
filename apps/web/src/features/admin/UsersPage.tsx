import { useInfiniteQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  CreatePlatformUserRequest,
  type AdminUserDetail,
  type PlatformMembership,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Input } from '../../components/Input.tsx';
import { Modal } from '../../components/Modal.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { useSubmit } from '../auth/useSubmit.ts';
import { formValues, validate } from '../auth/validation.ts';
import { adminApi } from './api.ts';
import { FormError, LoadError, Select } from './fields.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';

const roleOptions = () => [
  { value: 'PLATFORM_ADMIN', label: t('adminConsole.rolePlatformAdmin') },
  { value: 'PLATFORM_SUPPORT', label: t('adminConsole.rolePlatformSupport') },
];

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const container = getContainer();
  const api = adminApi(container.http);
  const submit = useSubmit(container.telemetry, 'admin.user.create');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = validate(CreatePlatformUserRequest, formValues(event.currentTarget));
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    const data = parsed.data;
    const ok = await submit.run(async () => {
      await api.createUser(data);
    });
    if (ok) {
      container.uiStore.getState().pushToast(t('adminConsole.userCreated'), 'success');
      onCreated();
      onClose();
    }
  }

  return (
    <Modal open title={t('adminConsole.newUserTitle')} onClose={onClose}>
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Input
          name="name"
          label={t('adminConsole.userName')}
          autoComplete="off"
          required
          error={submit.fieldErrors['name']}
        />
        <Input
          name="email"
          type="email"
          label={t('adminConsole.userEmail')}
          autoComplete="off"
          required
          error={submit.fieldErrors['email']}
        />
        <Input
          name="password"
          type="password"
          label={t('adminConsole.userPassword')}
          autoComplete="new-password"
          revealable
          required
          error={submit.fieldErrors['password']}
        />
        <Select
          name="roleKey"
          label={t('adminConsole.userRole')}
          options={roleOptions()}
          defaultValue="PLATFORM_SUPPORT"
          error={submit.fieldErrors['roleKey']}
        />
        <FormError message={submit.formError} />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={submit.busy}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RemoveMembershipModal({
  user,
  membership,
  onClose,
  onRemoved,
}: {
  user: AdminUserDetail;
  membership: PlatformMembership;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const container = getContainer();
  const api = adminApi(container.http);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await api.removeMembership(user.id, membership.id);
      container.uiStore.getState().pushToast(t('adminConsole.removeMembershipDone'), 'success');
      onRemoved();
      onClose();
    } catch (err) {
      if (isHttpError(err, 'CONFLICT')) setError(t('adminConsole.lastAdmin'));
      else if (isHttpError(err)) setError(err.message || t('common.unknownError'));
      else {
        container.telemetry.trackError(err, { component: 'admin.user.remove' });
        setError(t('common.unknownError'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title={t('adminConsole.removeMembershipTitle', { role: membership.roleKey, name: user.name })}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void confirm()}>
            {t('adminConsole.removeMembership')}
          </Button>
        </>
      }
    >
      <p className="text-sm text-text-muted">{t('adminConsole.removeMembershipBody')}</p>
      <FormError message={error} />
    </Modal>
  );
}

/** Platform users: list, create (PLATFORM_ADMIN or PLATFORM_SUPPORT), and remove a platform role. */
export function UsersPage() {
  const container = getContainer();
  const api = adminApi(container.http);
  const [q, setQ] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [applied, setApplied] = useState<{ q?: string; tenantId?: string }>({});
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<{
    user: AdminUserDetail;
    membership: PlatformMembership;
  } | null>(null);
  const users = useInfiniteQuery({
    queryKey: ['admin', 'users', applied],
    queryFn: ({ pageParam }) => api.users({ ...applied, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = users.data?.pages.flatMap((p) => p.items) ?? [];
  const refresh = () =>
    void container.queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied({ q: q.trim() || undefined, tenantId: tenantId.trim() || undefined });
  }

  return (
    <>
      <PageHeader
        title={t('adminConsole.usersTitle')}
        actions={<Button onClick={() => setCreating(true)}>{t('adminConsole.newUser')}</Button>}
      />
      <form onSubmit={search} noValidate className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Input
          name="q"
          type="search"
          label={t('adminConsole.search')}
          placeholder={t('adminConsole.searchPlaceholder')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Input
          name="tenantId"
          label={t('adminConsole.filterTenant')}
          value={tenantId}
          onChange={(e) => setTenantId(e.target.value)}
        />
        <div className="flex items-end">
          <Button type="submit" variant="secondary" block>
            {t('adminConsole.search')}
          </Button>
        </div>
      </form>
      <div className="mt-4">
        {users.isPending && <Skeleton lines={5} />}
        {users.isError && (
          <LoadError
            message={t('adminConsole.loadError')}
            onRetry={() => void users.refetch()}
            retryLabel={t('common.retry')}
          />
        )}
        {users.data && items.length === 0 && (
          <EmptyState
            title={t('adminConsole.usersEmpty')}
            body={t('adminConsole.usersEmptyBody')}
          />
        )}
        {items.length > 0 && (
          <ul className="flex flex-col gap-2">
            {items.map((user) => (
              <li
                key={user.id}
                className="flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-3"
              >
                <div>
                  <div className="font-semibold">{user.name}</div>
                  <div className="text-sm text-text-muted">
                    {user.email} · {t('adminConsole.tenantMfa')}:{' '}
                    {user.mfaEnabled ? t('common.yes') : t('common.no')}
                    {user.tenantId ? ` · ${t('adminConsole.userTenant')}: ${user.tenantId}` : ''}
                  </div>
                </div>
                {user.memberships.length > 0 && (
                  <ul
                    className="flex flex-wrap gap-2"
                    aria-label={t('adminConsole.userMemberships')}
                  >
                    {user.memberships.map((m) => (
                      <li
                        key={m.id}
                        className="flex items-center gap-2 rounded-card bg-primary-soft px-2 py-1 text-sm text-primary-soft-fg"
                      >
                        <span>{m.roleKey}</span>
                        <button
                          type="button"
                          onClick={() => setRemoving({ user, membership: m })}
                          aria-label={`${t('adminConsole.removeMembership')} ${m.roleKey} ${user.name}`}
                          className="min-h-8 rounded-card px-1 underline"
                        >
                          {t('adminConsole.removeMembership')}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
        {users.hasNextPage && (
          <div className="mt-3">
            <Button
              variant="secondary"
              loading={users.isFetchingNextPage}
              onClick={() => void users.fetchNextPage()}
            >
              {t('adminConsole.loadMore')}
            </Button>
          </div>
        )}
      </div>
      {creating && <CreateUserModal onClose={() => setCreating(false)} onCreated={refresh} />}
      {removing && (
        <RemoveMembershipModal
          user={removing.user}
          membership={removing.membership}
          onClose={() => setRemoving(null)}
          onRemoved={refresh}
        />
      )}
    </>
  );
}
