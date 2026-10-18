import { PlatformPlanCatalog } from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

// Responses (OpenAPI schemas; the contracts stay the single source)
export class PlatformPlanCatalogDto extends createZodDto(PlatformPlanCatalog) {}
