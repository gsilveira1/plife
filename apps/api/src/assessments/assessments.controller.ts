import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type {
  Assessment,
  AssessmentPage,
  SkinfoldEvolution,
  SkinfoldResult,
} from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { RequireEntitlement } from '../entitlements/decorators';
import { AssessmentsService } from './assessments.service';
import {
  AssessmentDto,
  AssessmentPageDto,
  CreatePostureAssessmentDto,
  CreateSkinfoldAssessmentDto,
  ListAssessmentsQueryDto,
  SkinfoldEvolutionDto,
  SkinfoldPreviewDto,
  SkinfoldResultDto,
} from './dto';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Trainer routes of the assessments (section 7.4). */
@ApiTags('assessments')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1')
export class AssessmentsController {
  constructor(private readonly assessments: AssessmentsService) {}

  @RequirePermission('assessment:write')
  @Post('assessments/skinfold/preview')
  @HttpCode(200)
  @ApiOperation({ summary: 'Calculates the skinfold result (JP7 + Siri) without a write' })
  @ApiOkResponse({ type: SkinfoldResultDto })
  preview(@Body() body: SkinfoldPreviewDto): SkinfoldResult {
    return this.assessments.preview(body);
  }

  @RequirePermission('assessment:write')
  @RequireEntitlement('SKINFOLD_ASSESSMENT')
  @Post('clients/:id/assessments/skinfold')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Records a skinfold assessment. The sex comes from the client; the age from the birth date when absent.',
  })
  @ApiCreatedResponse({ type: AssessmentDto })
  createSkinfold(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() body: CreateSkinfoldAssessmentDto,
  ): Promise<Assessment> {
    return this.assessments.createSkinfold(userOf(request), clientId, body);
  }

  @RequirePermission('assessment:write')
  @RequireEntitlement('POSTURE_ASSESSMENT')
  @Post('clients/:id/assessments/posture')
  @HttpCode(201)
  @ApiOperation({ summary: 'Records a posture assessment (checklist of section 8.5 and photos)' })
  @ApiCreatedResponse({ type: AssessmentDto })
  createPosture(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() body: CreatePostureAssessmentDto,
  ): Promise<Assessment> {
    return this.assessments.createPosture(userOf(request), clientId, body);
  }

  @RequirePermission('assessment:read')
  @Get('clients/:id/assessments')
  @ApiOperation({
    summary: 'History of the client, newest first. A flag off does not hide rows (RN30).',
  })
  @ApiOkResponse({ type: AssessmentPageDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Query() query: ListAssessmentsQueryDto,
  ): Promise<AssessmentPage> {
    return this.assessments.list(userOf(request), clientId, query);
  }

  @RequirePermission('assessment:read')
  @Get('clients/:id/assessments/skinfold/evolution')
  @ApiOperation({ summary: 'Fat percentage and weight over time (RN35), oldest first' })
  @ApiOkResponse({ type: SkinfoldEvolutionDto })
  evolution(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
  ): Promise<SkinfoldEvolution> {
    return this.assessments.evolution(userOf(request), clientId);
  }

  @RequirePermission('assessment:read')
  @Get('assessments/:id')
  @ApiOkResponse({ type: AssessmentDto })
  get(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) assessmentId: string,
  ): Promise<Assessment> {
    return this.assessments.get(userOf(request), assessmentId);
  }

  @RequirePermission('assessment:write')
  @Delete('assessments/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Deletes one assessment (audit `assessment.delete`)' })
  async remove(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) assessmentId: string,
  ): Promise<void> {
    await this.assessments.remove(userOf(request), assessmentId);
  }
}
