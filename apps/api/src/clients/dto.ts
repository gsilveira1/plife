import {
  ChangeModalityRequest,
  Client,
  ClientExport,
  ClientPage,
  CreateClientRequest,
  ListClientsQuery,
  ModalityChange,
  UpdateClientRequest,
  UpdateEntitlementsRequest,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

// Request bodies and queries (the contracts are the single source).
export class CreateClientDto extends createZodDto(CreateClientRequest) {}
export class UpdateClientDto extends createZodDto(UpdateClientRequest) {}
export class ListClientsQueryDto extends createZodDto(ListClientsQuery) {}
export class ChangeModalityDto extends createZodDto(ChangeModalityRequest) {}
export class UpdateEntitlementsDto extends createZodDto(UpdateEntitlementsRequest) {}

// Response schemas for the OpenAPI document.
export class ClientDto extends createZodDto(Client) {}
export class ClientPageDto extends createZodDto(ClientPage) {}
export class ModalityChangeDto extends createZodDto(ModalityChange) {}
export class ClientExportDto extends createZodDto(ClientExport) {}
