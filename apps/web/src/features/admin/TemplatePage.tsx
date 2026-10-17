import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { TemplateSchema, type AnamnesisTemplate } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { useSubmit } from '../auth/useSubmit.ts';
import { adminApi } from './api.ts';
import { FormError, LoadError, TextArea } from './fields.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';

export type TemplateCheck =
  | { ok: true; schema: TemplateSchema }
  | { ok: false; kind: 'json'; messages: string[] }
  | { ok: false; kind: 'schema'; messages: string[] };

/** Parses the textarea: first JSON, then the contract. Messages are pt-BR with the path. */
export function checkTemplateText(text: string): TemplateCheck {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, kind: 'json', messages: [t('adminConsole.templateInvalidJson')] };
  }
  const parsed = TemplateSchema.safeParse(json);
  if (parsed.success) return { ok: true, schema: parsed.data };
  const messages = parsed.error.issues
    .slice(0, 20)
    .map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`);
  return { ok: false, kind: 'schema', messages };
}

function TemplateForm({ initial }: { initial: AnamnesisTemplate }) {
  const container = getContainer();
  const api = adminApi(container.http);
  const [text, setText] = useState(() => JSON.stringify(initial.schema, null, 2));
  const [name, setName] = useState(initial.name);
  const [check, setCheck] = useState<TemplateCheck | null>(null);
  const submit = useSubmit(container.telemetry, 'admin.template');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);

  function onChange(value: string) {
    setText(value);
    setCheck(checkTemplateText(value));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = checkTemplateText(text);
    setCheck(result);
    if (!result.ok) return;
    const ok = await submit.run(async () => {
      const saved = await api.saveTemplate({
        name: name.trim() || undefined,
        schema: result.schema,
      });
      container.queryClient.setQueryData(['admin', 'template'], saved);
      setText(JSON.stringify(saved.schema, null, 2));
      container.uiStore
        .getState()
        .pushToast(t('adminConsole.templateSaved', { version: saved.version }), 'success');
    });
    if (!ok) return;
  }

  const errorText = check && !check.ok ? check.messages : null;
  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">{t('adminConsole.templateHelp')}</p>
      <Input
        name="name"
        label={t('adminConsole.templateName')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={submit.fieldErrors['name']}
      />
      <TextArea
        name="schema"
        label={t('adminConsole.templateJson')}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        rows={24}
        spellCheck={false}
        className="font-mono text-sm"
        error={errorText ? t('adminConsole.templateInvalid') : submit.fieldErrors['schema']}
      />
      {errorText && (
        <ul className="list-disc rounded-card bg-danger-soft p-3 pl-8 text-sm text-danger-soft-fg">
          {errorText.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      <FormError message={submit.formError} />
      <div>
        <Button type="submit" loading={submit.busy} disabled={Boolean(errorText)}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

/** JSON editor of the platform anamnesis template. Saving creates a new version (`tenantId = null`). */
export function TemplatePage() {
  const api = adminApi(getContainer().http);
  const template = useQuery({ queryKey: ['admin', 'template'], queryFn: api.template });
  return (
    <>
      <PageHeader
        title={t('adminConsole.templateTitle')}
        subtitle={
          template.data
            ? t('adminConsole.templateSubtitle', {
                version: template.data.version,
                name: template.data.name,
              })
            : undefined
        }
      />
      {template.isPending && <Skeleton lines={8} />}
      {template.isError && (
        <LoadError
          message={t('adminConsole.loadError')}
          onRetry={() => void template.refetch()}
          retryLabel={t('common.retry')}
        />
      )}
      {template.data && <TemplateForm initial={template.data} />}
    </>
  );
}
