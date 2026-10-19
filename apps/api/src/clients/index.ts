export { ClientsModule } from './clients.module';
export {
  ClientsService,
  ClientPurgeIncompleteError,
  ANONYMIZED_NAME,
  DEFAULT_RETENTION_DAYS,
} from './clients.service';
export { ClientsRepository } from './clients.repository';
export { findClientOrThrow, findClientRefOrThrow } from './client-lookup';
export type { ClientRef } from './client-lookup';
export { ClientExportRegistry, CLIENT_EXPORT_CONTRIBUTORS } from './client-export';
export { ClientPurgeRegistry, CLIENT_PURGE_SECTIONS } from './client-purge';
export type { ClientDataPurger, ClientPurgeResult, ClientPurgeSection } from './client-purge';
export type {
  ClientExportContributor,
  ClientExportContext,
  ClientExportSection,
} from './client-export';
export { canActivateClient } from './plan-limit';
