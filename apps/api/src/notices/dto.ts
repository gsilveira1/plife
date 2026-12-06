import {
  NoticeCountDto as NoticeCountSchema,
  NoticeListDto as NoticePageSchema,
  NoticeListQuery,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

// Queries (the contracts are the single source).
export class NoticeListQueryDto extends createZodDto(NoticeListQuery) {}

// Response schemas for the OpenAPI document.
export class NoticePageDto extends createZodDto(NoticePageSchema) {}
export class NoticeCountDto extends createZodDto(NoticeCountSchema) {}
