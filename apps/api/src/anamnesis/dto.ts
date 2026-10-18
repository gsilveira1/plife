import {
  ListAnamnesesQuery,
  RequestAnamnesisRequest,
  SaveTemplateRequest,
  SubmitAnamnesisRequest,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

export class SaveTemplateDto extends createZodDto(SaveTemplateRequest) {}
export class RequestAnamnesisDto extends createZodDto(RequestAnamnesisRequest) {}
export class ListAnamnesesQueryDto extends createZodDto(ListAnamnesesQuery) {}
export class SubmitAnamnesisDto extends createZodDto(SubmitAnamnesisRequest) {}
