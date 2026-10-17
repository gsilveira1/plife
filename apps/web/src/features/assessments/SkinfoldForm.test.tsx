import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SkinfoldForm } from './SkinfoldForm.tsx';
import { createUiStore } from '../../stores/uiStore.ts';
import { HttpError, type HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

const CLIENT_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62';
let post: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  post = vi.fn();
  container = {
    http: { post } as unknown as HttpClient,
    telemetry: noopTelemetry(),
    uiStore: createUiStore(undefined),
  } as unknown as Container;
});

/** Reference case of section 8.1: 34 years, 52 kg, folds 5/7/3/5/10/3/11. */
async function typeReferenceCase(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Altura (cm)'), '170');
  await user.type(screen.getByLabelText('Peso (kg)'), '52');
  const folds: [string, string][] = [
    ['Peitoral', '5'],
    ['Tríceps', '7'],
    ['Axilar média', '3'],
    ['Subescapular', '5'],
    ['Coxa', '10'],
    ['Supra-ilíaca', '3'],
    ['Abdominal', '11'],
  ];
  const foldsGroup = within(screen.getByRole('group', { name: 'Dobras (mm)' }));
  for (const [label, value] of folds) {
    await user.type(foldsGroup.getByRole('spinbutton', { name: label }), value);
  }
}

describe('SkinfoldForm', () => {
  it('previews the reference case for a man while the trainer types (6,59 %)', async () => {
    const user = userEvent.setup();
    const { container: el } = render(
      <SkinfoldForm
        container={container}
        client={{ id: CLIENT_ID, sex: 'MALE', birthDate: null }}
        onCreated={() => undefined}
      />,
    );
    expect(screen.getByText(/Preencha as 7 dobras/)).toBeInTheDocument();
    expect(screen.getByLabelText('% de gordura alvo')).toHaveValue(15);
    await user.type(screen.getByLabelText('Idade na data (anos)'), '34');
    await typeReferenceCase(user);
    const results = screen.getByTestId('skinfold-results');
    expect(results.querySelector('[data-result="fatPct"]')).toHaveTextContent('6,59');
    expect(results.querySelector('[data-result="bodyDensity"]')).toHaveTextContent('1,0841');
    expect(results.querySelector('[data-result="fatMassKg"]')).toHaveTextContent('3,43');
    expect(results.querySelector('[data-result="leanMassKg"]')).toHaveTextContent('48,57');
    expect(results.querySelector('[data-result="idealWeightKg"]')).toHaveTextContent('57,15');
    expect(post).not.toHaveBeenCalled();
    await expectNoA11yViolations(el);
  });

  it('previews the reference case for a woman (11,30 %) with the age from the birth date, then submits', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    const created = { id: 'x', type: 'SKINFOLD' };
    post.mockResolvedValue(created);
    render(
      <SkinfoldForm
        container={container}
        client={{ id: CLIENT_ID, sex: 'FEMALE', birthDate: '1992-05-10' }}
        onCreated={onCreated}
      />,
    );
    expect(screen.getByLabelText('% de gordura alvo')).toHaveValue(25);
    expect(screen.queryByLabelText('Idade na data (anos)')).not.toBeInTheDocument();
    expect(screen.getByText(/Calculada pela data de nascimento/)).toBeInTheDocument();
    await typeReferenceCase(user);
    const girthsGroup = within(screen.getByRole('group', { name: 'Perimetria (cm)' }));
    await user.type(girthsGroup.getByRole('spinbutton', { name: 'Cintura' }), '70.5');
    expect(
      screen.getByTestId('skinfold-results').querySelector('[data-result="fatPct"]'),
    ).toHaveTextContent('11,30');
    expect(
      screen.getByTestId('skinfold-results').querySelector('[data-result="idealWeightKg"]'),
    ).toHaveTextContent('61,50');
    await user.click(screen.getByRole('button', { name: 'Registrar avaliação' }));
    expect(post).toHaveBeenCalledTimes(1);
    const [path, body, options] = post.mock.calls[0] as [
      string,
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(path).toBe(`/v1/clients/${CLIENT_ID}/assessments/skinfold`);
    expect(body).toMatchObject({
      heightCm: 170,
      weightKg: 52,
      targetFatPct: 25,
      folds: {
        chest: 5,
        triceps: 7,
        midaxillary: 3,
        subscapular: 5,
        thigh: 10,
        suprailiac: 3,
        abdominal: 11,
      },
      girths: { waist: 70.5 },
    });
    expect(body).not.toHaveProperty('ageYears');
    expect(options['idempotencyKey']).toEqual(expect.any(String));
    expect(onCreated).toHaveBeenCalledWith(created);
  });

  it('blocks the form when the client has no sex, and shows the API error', async () => {
    const user = userEvent.setup();
    const first = render(
      <SkinfoldForm
        container={container}
        client={{ id: CLIENT_ID, sex: null, birthDate: null }}
        onCreated={() => undefined}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/não tem sexo/);
    expect(screen.getByRole('button', { name: 'Registrar avaliação' })).toBeDisabled();
    first.unmount();

    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        code: 'ENTITLEMENT_DISABLED',
      }),
    );
    render(
      <SkinfoldForm
        container={container}
        client={{ id: CLIENT_ID, sex: 'MALE', birthDate: '1992-05-10' }}
        onCreated={() => undefined}
      />,
    );
    await typeReferenceCase(user);
    await user.click(screen.getByRole('button', { name: 'Registrar avaliação' }));
    expect(
      await screen.findByText('Este recurso não está liberado para este cliente.'),
    ).toBeInTheDocument();
  });
});
