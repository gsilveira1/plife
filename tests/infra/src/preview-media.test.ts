/**
 * Patch 2 (section 16.5): the pull request preview runs the API with `MEDIA_ENABLED=false`, because a
 * preview has no S3 bucket and no media worker. The test reads the workflow and the script; it deploys
 * nothing. It runs the argument checks of the script with `bash` (they stop before any `flyctl` call).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const SCRIPT = join(ROOT, 'infra', 'scripts', 'preview.sh');
const PREVIEW = readFileSync(SCRIPT, 'utf8');
const CI = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');

/** The text of the `preview` job of `ci.yml` (from its key to the next job key or the end). */
function previewJob(): string {
  const start = CI.indexOf('\n  preview:\n');
  if (start < 0) throw new Error('the preview job is not in ci.yml');
  const rest = CI.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** The `flyctl deploy` command of the API app, with its continuation lines. */
function apiDeploy(): string {
  const match = /flyctl deploy \. --app "\$API_APP"(?:[^\n]*\\\n)*[^\n]*\n/.exec(PREVIEW);
  if (!match) throw new Error('the API deploy is not in preview.sh');
  return match[0];
}

describe('preview app: media off (patch 2)', () => {
  it('the preview job of the workflow sets PREVIEW_MEDIA_ENABLED=false', () => {
    expect(previewJob()).toMatch(/\n\s+PREVIEW_MEDIA_ENABLED: 'false'\n/);
    expect(previewJob()).toContain('infra/scripts/preview.sh up');
  });

  it('the script gives MEDIA_ENABLED to the API deploy, with false as the default', () => {
    expect(PREVIEW).toContain('MEDIA_ENABLED="${PREVIEW_MEDIA_ENABLED:-false}"');
    expect(apiDeploy()).toContain('--env "MEDIA_ENABLED=${MEDIA_ENABLED}"');
  });

  it('the script writes the e-mails of the API to the log, not to the production Mailpit', () => {
    expect(apiDeploy()).toContain('--env "MAIL_TRANSPORT=log"');
    expect(apiDeploy()).toContain('--env "MAIL_SMTP_URL="');
  });

  it('the script scales the worker process group to zero when the media is off', () => {
    expect(PREVIEW).toMatch(
      /if \[\[ "\$MEDIA_ENABLED" == "false" \]\]; then[\s\S]*?flyctl scale count worker=0 --app "\$API_APP" --yes/,
    );
  });

  it('the script refuses a value of PREVIEW_MEDIA_ENABLED that is not true or false', () => {
    const result = spawnSync('bash', [SCRIPT, 'url', '1'], {
      env: { PATH: process.env['PATH'] ?? '', PREVIEW_MEDIA_ENABLED: 'yes' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('PREVIEW_MEDIA_ENABLED must be true or false');
  });

  it('the script accepts the default and prints the URL of the preview', () => {
    const result = spawnSync('bash', [SCRIPT, 'url', '7'], {
      env: { PATH: process.env['PATH'] ?? '' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('https://personallife-pr-7-web.fly.dev');
  });
});
