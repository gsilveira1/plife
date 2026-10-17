import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
import type { Exercise, ExercisePage } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { ExerciseDto, ExercisePageDto, ListExercisesQueryDto, SaveExerciseDto } from './dto';
import { ExercisesService } from './exercises.service';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Exercise library of the trainer area (section 7.1 `exercises`). */
@ApiTags('exercises')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/exercises')
export class ExercisesController {
  constructor(private readonly exercises: ExercisesService) {}

  @RequirePermission('exercise:read')
  @Get()
  @ApiOperation({
    summary: 'Platform library plus the exercises of the tenant. Keyset page by name and id.',
  })
  @ApiOkResponse({ type: ExercisePageDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Query() query: ListExercisesQueryDto,
  ): Promise<ExercisePage> {
    return this.exercises.list(userOf(request), query);
  }

  @RequirePermission('exercise:read')
  @Get(':id')
  @ApiOkResponse({ type: ExerciseDto })
  get(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Exercise> {
    return this.exercises.get(userOf(request), id);
  }

  @RequirePermission('exercise:write')
  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Creates an exercise of the tenant.' })
  @ApiCreatedResponse({ type: ExerciseDto })
  create(@Req() request: RequestWithPrincipal, @Body() body: SaveExerciseDto): Promise<Exercise> {
    return this.exercises.create(userOf(request), body);
  }

  @RequirePermission('exercise:write')
  @Put(':id')
  @ApiOperation({ summary: 'Updates an exercise of the tenant. Platform rows answer 403.' })
  @ApiOkResponse({ type: ExerciseDto })
  update(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveExerciseDto,
  ): Promise<Exercise> {
    return this.exercises.update(userOf(request), id, body);
  }

  @RequirePermission('exercise:write')
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Deactivates an exercise of the tenant. 409 when a sheet references it.',
  })
  async remove(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.exercises.remove(userOf(request), id);
  }
}
