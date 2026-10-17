import type { HttpClient } from '../services/http.ts';
import type { Telemetry } from '../services/telemetry.ts';

/**
 * Ports that the async actions of the stores use. They are lazy so a store can exist before the
 * island boot wires the container, and so tests inject fakes.
 */
export interface StorePorts {
  http: () => HttpClient;
  telemetry: () => Telemetry;
}
