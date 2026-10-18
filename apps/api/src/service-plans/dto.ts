import {
  AssignClientServicePlanRequest,
  ClientServicePlanHistory,
  CreateServicePlanRequest,
  ListServicePlansQuery,
  ServicePlan,
  ServicePlanPage,
  UpdateServicePlanRequest,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

// Request bodies and queries (the contracts are the single source).
export class CreateServicePlanDto extends createZodDto(CreateServicePlanRequest) {}
export class UpdateServicePlanDto extends createZodDto(UpdateServicePlanRequest) {}
export class ListServicePlansQueryDto extends createZodDto(ListServicePlansQuery) {}
export class AssignClientServicePlanDto extends createZodDto(AssignClientServicePlanRequest) {}

// Response schemas for the OpenAPI document.
export class ServicePlanDto extends createZodDto(ServicePlan) {}
export class ServicePlanPageDto extends createZodDto(ServicePlanPage) {}
export class ClientServicePlanHistoryDto extends createZodDto(ClientServicePlanHistory) {}
