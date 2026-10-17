import { describe, expect, it } from 'vitest';
import { formatReport, normalizePath, reportEndpoints } from './openapi-report.js';

const catalogue = [
  { method: 'GET', path: '/v1/clients', group: 'clients' },
  { method: 'POST', path: '/v1/clients', group: 'clients' },
  { method: 'PUT', path: '/v1/clients/:id/pin', group: 'clients' },
] as const;

const openapi = {
  paths: {
    '/v1/clients': { get: {}, post: {} },
    '/v1/clients/{id}/pin': { put: {} },
    '/v1/clients/{id}/export': { get: {} },
    '/v1/health': { get: {}, parameters: [] },
  },
};

describe('normalizePath', () => {
  it('turns OpenAPI parameters into express style', () => {
    expect(normalizePath('/v1/clients/{clientId}/sheets/{id}')).toBe('/v1/clients/:id/sheets/:id');
    expect(normalizePath('/v1/clients/:id')).toBe('/v1/clients/:id');
    expect(normalizePath('/v1/clients/')).toBe('/v1/clients');
  });
});

describe('reportEndpoints', () => {
  it('lists the routes of the document that the client does not have, and the reverse', () => {
    const report = reportEndpoints(openapi, catalogue);
    expect(report.missingInClient).toEqual(['GET /v1/clients/:id/export', 'GET /v1/health']);
    expect(report.missingInApi).toEqual([]);
    expect(report.matched).toBe(3);
  });

  it('reports routes of the client that the document does not have', () => {
    const report = reportEndpoints({ paths: { '/v1/clients': { get: {} } } }, catalogue);
    expect(report.missingInApi).toEqual(['POST /v1/clients', 'PUT /v1/clients/:id/pin']);
  });

  it('ignores non-operation keys and accepts a document without paths', () => {
    expect(reportEndpoints({}, catalogue).missingInApi).toHaveLength(3);
  });
});

describe('formatReport', () => {
  it('prints a readable summary', () => {
    const text = formatReport(reportEndpoints(openapi, catalogue));
    expect(text).toContain('matched: 3');
    expect(text).toContain('missing in client (2)');
    expect(text).toContain('GET /v1/health');
    expect(text).toContain('missing in api (0)');
  });
});
