import type { HttpMethod } from './http.js';

const METHODS: readonly string[] = ['get', 'post', 'put', 'patch', 'delete'];

/** The part of an OpenAPI 3 document that the report reads. */
export interface OpenApiLike {
  paths?: Record<string, Record<string, unknown>>;
}

export interface EndpointRef {
  method: HttpMethod | string;
  path: string;
}

export interface EndpointReport {
  matched: number;
  /** Routes in the OpenAPI document and not in the client. */
  missingInClient: string[];
  /** Routes in the client and not in the OpenAPI document. */
  missingInApi: string[];
}

/** `/v1/clients/{clientId}/sheets/{id}` becomes `/v1/clients/:id/sheets/:id`. Every parameter name becomes `id`. */
export function normalizePath(path: string): string {
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return trimmed.replace(/\{[^}]+\}/g, ':id').replace(/:\w+/g, ':id');
}

function key(method: string, path: string): string {
  return `${method.toUpperCase()} ${normalizePath(path)}`;
}

/** Compare the routes of an OpenAPI document with the routes of the client. */
export function reportEndpoints(
  doc: OpenApiLike,
  catalogue: readonly EndpointRef[],
): EndpointReport {
  const apiRoutes = new Set<string>();
  for (const [path, item] of Object.entries(doc.paths ?? {})) {
    for (const method of Object.keys(item)) {
      if (METHODS.includes(method.toLowerCase())) {
        apiRoutes.add(key(method, path));
      }
    }
  }
  const clientRoutes = new Set(catalogue.map((e) => key(e.method, e.path)));
  const missingInClient = [...apiRoutes].filter((r) => !clientRoutes.has(r)).sort();
  const missingInApi = [...clientRoutes].filter((r) => !apiRoutes.has(r)).sort();
  const matched = [...clientRoutes].filter((r) => apiRoutes.has(r)).length;
  return { matched, missingInClient, missingInApi };
}

export function formatReport(report: EndpointReport): string {
  const lines = [
    `matched: ${report.matched}`,
    `missing in client (${report.missingInClient.length}):`,
    ...report.missingInClient.map((r) => `  ${r}`),
    `missing in api (${report.missingInApi.length}):`,
    ...report.missingInApi.map((r) => `  ${r}`),
  ];
  return lines.join('\n');
}
