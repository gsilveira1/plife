import {
  Assessment,
  AssessmentPage,
  CreatePostureAssessmentRequest,
  CreateSkinfoldAssessmentRequest,
  LinkAssessmentsResponse,
  ListAssessmentsQuery,
  SkinfoldEvolution,
  SkinfoldInput,
  SkinfoldResult,
} from '@personallife/contracts';
import { createZodDto } from '../common/zod-dto';

export class SkinfoldPreviewDto extends createZodDto(SkinfoldInput) {}
export class CreateSkinfoldAssessmentDto extends createZodDto(CreateSkinfoldAssessmentRequest) {}
export class CreatePostureAssessmentDto extends createZodDto(CreatePostureAssessmentRequest) {}
export class ListAssessmentsQueryDto extends createZodDto(ListAssessmentsQuery) {}

export class SkinfoldResultDto extends createZodDto(SkinfoldResult) {}
export class AssessmentPageDto extends createZodDto(AssessmentPage) {}
export class SkinfoldEvolutionDto extends createZodDto(SkinfoldEvolution) {}
export class LinkAssessmentsResponseDto extends createZodDto(LinkAssessmentsResponse) {}

/** A discriminated union cannot be a class base, so the assessment DTO is a named value. */
export const AssessmentDto = createZodDto(Assessment);
Object.defineProperty(AssessmentDto, 'name', { value: 'AssessmentDto' });
