import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmptyState } from './EmptyState.tsx';
import { isActivePath, NavBar } from './NavBar.tsx';
import { OfflineBanner } from './OfflineBanner.tsx';
import { PageHeader } from './PageHeader.tsx';
import { Skeleton } from './Skeleton.tsx';
import { UpdateAvailableBanner } from './UpdateAvailableBanner.tsx';
import { expectNoA11yViolations } from '../test/axe.ts';

describe('EmptyState', () => {
  it('renders title, body, and action', async () => {
    const { container } = render(
      <EmptyState
        title="Nenhuma ficha ativa"
        body="Fale com seu personal."
        action={<a href="/">Início</a>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Nenhuma ficha ativa' })).toBeInTheDocument();
    expect(screen.getByText('Fale com seu personal.')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

describe('Skeleton', () => {
  it('announces loading once', async () => {
    const { container } = render(<Skeleton lines={2} />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    await expectNoA11yViolations(container);
  });
});

describe('PageHeader', () => {
  it('renders the h1 and the actions', async () => {
    const { container } = render(
      <PageHeader
        title="Clientes"
        subtitle="12 ativos"
        actions={<button type="button">Novo</button>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Clientes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Novo' })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

describe('NavBar', () => {
  const items = [
    { to: '/app', label: 'Painel' },
    { to: '/app/clients', label: 'Clientes' },
  ];

  it('marks the active item with aria-current', async () => {
    const { container } = render(
      <NavBar
        items={items}
        currentPath="/app/clients/1"
        renderLink={(item, active, className) => (
          <a href={item.to} aria-current={active ? 'page' : undefined} className={className}>
            {item.label}
          </a>
        )}
      />,
    );
    expect(screen.getByRole('link', { name: 'Clientes' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Painel' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('navigation')).toHaveAccessibleName('Navegação principal');
    await expectNoA11yViolations(container);
  });

  it('P2-W7: marks only the item with the longest matching prefix', () => {
    render(
      <NavBar
        items={[
          { to: '/sheets', label: 'Fichas' },
          { to: '/account', label: 'Conta' },
          { to: '/account/plans', label: 'Planos da plataforma' },
        ]}
        currentPath="/account/plans"
        renderLink={(item, active, className) => (
          <a href={item.to} aria-current={active ? 'page' : undefined} className={className}>
            {item.label}
          </a>
        )}
      />,
    );
    const current = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Planos da plataforma']);
  });

  it('isActivePath matches the root only exactly', () => {
    expect(isActivePath('/app', '/app', true)).toBe(true);
    expect(isActivePath('/app/clients', '/app', true)).toBe(false);
    expect(isActivePath('/app/clients/9', '/app/clients', false)).toBe(true);
  });
});

describe('OfflineBanner', () => {
  it('renders nothing when online and synced', () => {
    const { container } = render(<OfflineBanner online status="synced" pendingCount={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the offline message', async () => {
    const { container } = render(
      <OfflineBanner online={false} status="offline" pendingCount={2} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Você está sem internet');
    await expectNoA11yViolations(container);
  });

  it('shows the pending count when offline, and only one time when online', () => {
    const { rerender } = render(<OfflineBanner online={false} status="offline" pendingCount={2} />);
    expect(screen.getByRole('status')).toHaveTextContent('2 registro(s) aguardando envio');
    rerender(<OfflineBanner online status="idle" pendingCount={2} />);
    expect(screen.getAllByText('2 registro(s) aguardando envio')).toHaveLength(1);
  });

  it('shows the error with retry and discard', async () => {
    const onRetry = vi.fn();
    const onDiscard = vi.fn();
    const { container } = render(
      <OfflineBanner
        online
        status="error"
        pendingCount={1}
        errorMessage="Ficha arquivada"
        onRetry={onRetry}
        onDiscard={onDiscard}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Ficha arquivada');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await userEvent.click(screen.getByRole('button', { name: 'Descartar registro' }));
    expect(onRetry).toHaveBeenCalled();
    expect(onDiscard).toHaveBeenCalled();
    // Project rule: touch targets of 44 px or more (`min-h-11`).
    for (const name of ['Tentar novamente', 'Descartar registro'])
      expect(screen.getByRole('button', { name }).className).toContain('min-h-11');
    await expectNoA11yViolations(container);
  });
});

describe('UpdateAvailableBanner', () => {
  it('offers to update or to wait', async () => {
    const onUpdate = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <UpdateAvailableBanner visible onUpdate={onUpdate} onDismiss={onDismiss} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Nova versão disponível');
    await userEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Depois' }));
    expect(onUpdate).toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('renders nothing when hidden', () => {
    const { container } = render(
      <UpdateAvailableBanner
        visible={false}
        onUpdate={() => undefined}
        onDismiss={() => undefined}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
