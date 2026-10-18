/**
 * Content-Security-Policy of the web container (review findings R-A1 and R-S5, section 15.5).
 *
 * The test does not start a container. It does the same steps as the nginx entrypoint:
 * 1. It runs `nginx-require-env.sh` with `sh` and the sample environment (the start-up check).
 * 2. It renders the security header template with the variables of `NGINX_ENVSUBST_FILTER`
 *    (the same rule as `20-envsubst-on-templates.sh`: only the listed variables are replaced).
 * Then it reads the directives of the rendered header.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const DOCKER = join(ROOT, 'infra', 'docker');
const REQUIRE_ENV = join(DOCKER, 'nginx-require-env.sh');
const TEMPLATE = readFileSync(join(DOCKER, 'nginx-security-headers.conf.template'), 'utf8');
const DOCKERFILE = readFileSync(join(DOCKER, 'web.Dockerfile'), 'utf8');
const FLY_WEB = readFileSync(join(ROOT, 'infra', 'fly', 'fly.web.toml'), 'utf8');

const CDN = 'https://media.example.test';
const BUCKET = 'https://fly.storage.tigris.dev';
const OTLP = 'https://otel.example.test';

type Env = Record<string, string>;

/** The variable names of `NGINX_ENVSUBST_FILTER` in the web image. */
function envsubstVariables(): string[] {
  const match = /NGINX_ENVSUBST_FILTER='\^\(([^)]+)\)\$'/.exec(DOCKERFILE);
  if (!match?.[1]) throw new Error('NGINX_ENVSUBST_FILTER not found in web.Dockerfile');
  return match[1].split('|');
}

/** The `ENV` defaults of the runtime stage for the listed variables (for example `CSP_MEDIA_SRC=''`). */
function imageDefaults(names: readonly string[]): Env {
  const out: Env = {};
  for (const name of names) {
    const match = new RegExp(`\\b${name}=('[^']*'|\\S+)`).exec(DOCKERFILE);
    if (match?.[1] !== undefined) out[name] = match[1].replace(/^'|'$/g, '');
  }
  return out;
}

/** The `[env]` values of a Fly config. */
function flyEnv(toml: string): Env {
  const section = /\[env\]([\s\S]*?)(?:\n\[|$)/.exec(toml)?.[1] ?? '';
  const out: Env = {};
  for (const match of section.matchAll(/^\s*([A-Z0-9_]+)\s*=\s*"([^"]*)"/gm)) {
    out[match[1]!] = match[2]!;
  }
  return out;
}

/** Renders the template like envsubst with an explicit variable list. A variable that is not set gives ''. */
function render(env: Env): string {
  const names = envsubstVariables();
  const values = { ...imageDefaults(names), ...env };
  return TEMPLATE.replace(/\$\{([A-Z0-9_]+)\}/g, (whole, name: string) =>
    names.includes(name) ? (values[name] ?? '') : whole,
  );
}

/** The directives of the rendered CSP header, each as a list of sources. */
function cspOf(rendered: string): Map<string, string[]> {
  const header = /add_header Content-Security-Policy "([^"]*)"/.exec(rendered)?.[1];
  if (header === undefined) throw new Error('Content-Security-Policy header not found');
  const out = new Map<string, string[]>();
  for (const part of header.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) out.set(name, sources);
  }
  return out;
}

function runRequireEnv(env: Env) {
  const result = spawnSync('sh', [REQUIRE_ENV], {
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', API_UPSTREAM: 'http://api:3000', ...env },
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('web CSP header', () => {
  it('allows the media CDN in img-src, media-src and connect-src, and the upload bucket in connect-src', () => {
    const csp = cspOf(
      render({ CSP_MEDIA_SRC: CDN, CSP_UPLOAD_SRC: BUCKET, CSP_CONNECT_SRC: OTLP }),
    );
    expect(csp.get('img-src')).toContain(CDN);
    expect(csp.get('media-src')).toEqual(["'self'", 'blob:', CDN]);
    expect(csp.get('connect-src')).toEqual(expect.arrayContaining(["'self'", OTLP, CDN, BUCKET]));
    // The upload bucket is not a media source: the client page never reads the raw bucket.
    expect(csp.get('media-src')).not.toContain(BUCKET);
    expect(csp.get('img-src')).not.toContain(BUCKET);
    expect(csp.get('frame-src')).toEqual(['https://www.youtube-nocookie.com']);
    expect(csp.get('default-src')).toEqual(["'self'"]);
  });

  it('renders a valid header when the media variables are empty (same-origin media in local runs)', () => {
    const csp = cspOf(render({}));
    expect(csp.get('media-src')).toEqual(["'self'", 'blob:']);
    expect(csp.get('connect-src')).toEqual(["'self'"]);
  });

  it('replaces every variable of the template (each one is in NGINX_ENVSUBST_FILTER)', () => {
    const rendered = render({ CSP_MEDIA_SRC: CDN, CSP_UPLOAD_SRC: BUCKET });
    expect(rendered).not.toMatch(/\$\{[A-Z0-9_]+\}/);
  });

  it('the production config sets a media CDN origin and an upload bucket origin, and requires them', () => {
    const env = flyEnv(FLY_WEB);
    expect(env.CSP_MEDIA_SRC).toMatch(/^https:\/\/[a-z0-9.-]+$/);
    expect(env.CSP_UPLOAD_SRC).toMatch(/^https:\/\/[a-z0-9.-]+$/);
    expect(env.CSP_REQUIRE_MEDIA_ORIGINS).toBe('true');
    const check = runRequireEnv(env);
    expect(check.stderr).toBe('');
    expect(check.status).toBe(0);
    const csp = cspOf(render(env));
    expect(csp.get('media-src')).toContain(env.CSP_MEDIA_SRC);
    expect(csp.get('connect-src')).toEqual(
      expect.arrayContaining([env.CSP_MEDIA_SRC, env.CSP_UPLOAD_SRC]),
    );
  });
});

describe('web start-up check of the CSP origins (nginx-require-env.sh)', () => {
  it('accepts valid origins and logs them', () => {
    const result = runRequireEnv({
      CSP_MEDIA_SRC: CDN,
      CSP_UPLOAD_SRC: `${BUCKET} https://media-raw.fly.storage.tigris.dev`,
      CSP_CONNECT_SRC: 'http://localhost:4318',
      CSP_REQUIRE_MEDIA_ORIGINS: 'true',
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`CSP_MEDIA_SRC=${CDN}`);
    expect(result.stdout).toContain(`CSP_UPLOAD_SRC=${BUCKET}`);
  });

  it.each([
    ['a path', 'https://media.example.test/ex'],
    ['a trailing slash', 'https://media.example.test/'],
    ['a wildcard', 'https://*.example.test'],
    ['a directive injection', 'https://media.example.test; script-src *'],
    ['a keyword', "'unsafe-inline'"],
    ['a plain http host', 'http://media.example.test'],
    ['no scheme', 'media.example.test'],
    ['a scheme only', 'https:'],
    ['upper case', 'https://Media.Example.test'],
  ])('refuses %s in CSP_MEDIA_SRC and logs the value', (_case, value) => {
    const result = runRequireEnv({ CSP_MEDIA_SRC: value });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('CSP_MEDIA_SRC');
    expect(result.stderr).toContain(value);
  });

  it('refuses an invalid CSP_UPLOAD_SRC and an invalid CSP_CONNECT_SRC', () => {
    expect(runRequireEnv({ CSP_UPLOAD_SRC: 'https://bucket.test/media-raw' }).status).toBe(1);
    expect(runRequireEnv({ CSP_CONNECT_SRC: 'https://ok.test "x' }).status).toBe(1);
  });

  it('refuses empty media origins when CSP_REQUIRE_MEDIA_ORIGINS=true (production)', () => {
    const noMedia = runRequireEnv({ CSP_UPLOAD_SRC: BUCKET, CSP_REQUIRE_MEDIA_ORIGINS: 'true' });
    expect(noMedia.status).toBe(1);
    expect(noMedia.stderr).toContain('CSP_MEDIA_SRC');
    const noUpload = runRequireEnv({ CSP_MEDIA_SRC: CDN, CSP_REQUIRE_MEDIA_ORIGINS: 'true' });
    expect(noUpload.status).toBe(1);
    expect(noUpload.stderr).toContain('CSP_UPLOAD_SRC');
  });

  it('accepts empty media origins when the media is on the same origin (local runs)', () => {
    expect(runRequireEnv({}).status).toBe(0);
  });
});
