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
import type { Sheet, SheetPage, SheetWithExercises } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import {
  CreateSheetDto,
  DuplicateSheetQueryDto,
  ListAllSheetsQueryDto,
  ListSheetsQueryDto,
  SheetDto,
  SheetPageDto,
  SheetWithExercisesDto,
  UpdateSheetDto,
} from './dto';
import { WorkoutSheetsService } from './workout-sheets.service';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/** Workout sheets of the trainer area (section 7.4). */
@ApiTags('sheets')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1')
export class WorkoutSheetsController {
  constructor(private readonly sheets: WorkoutSheetsService) {}

  @RequirePermission('sheet:write')
  @Post('clients/:id/sheets')
  @HttpCode(201)
  @ApiOperation({ summary: 'Creates a DRAFT sheet with its workouts and items (RN10).' })
  @ApiCreatedResponse({ type: SheetDto })
  create(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Body() body: CreateSheetDto,
  ): Promise<Sheet> {
    return this.sheets.create(userOf(request), clientId, body);
  }

  @RequirePermission('sheet:read')
  @Get('clients/:id/sheets')
  @ApiOperation({ summary: 'Sheets of one client: the active one first, then newest first.' })
  @ApiOkResponse({ type: SheetPageDto })
  listOfClient(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) clientId: string,
    @Query() query: ListSheetsQueryDto,
  ): Promise<SheetPage> {
    return this.sheets.listOfClient(userOf(request), clientId, query);
  }

  @RequirePermission('sheet:read')
  @Get('sheets')
  @ApiOperation({
    summary: 'Every sheet the user can read, newest first (additive to section 7.4).',
  })
  @ApiOkResponse({ type: SheetPageDto })
  listAll(
    @Req() request: RequestWithPrincipal,
    @Query() query: ListAllSheetsQueryDto,
  ): Promise<SheetPage> {
    return this.sheets.listAll(userOf(request), query);
  }

  @RequirePermission('sheet:read')
  @Get('sheets/:id')
  @ApiOkResponse({ type: SheetDto })
  get(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sheetId: string,
  ): Promise<Sheet> {
    return this.sheets.get(userOf(request), sheetId);
  }

  @RequirePermission('sheet:read')
  @Get('sheets/:id/full')
  @ApiOperation({ summary: 'The sheet with the exercises it references, for offline rendering.' })
  @ApiOkResponse({ type: SheetWithExercisesDto })
  getFull(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sheetId: string,
  ): Promise<SheetWithExercises> {
    return this.sheets.getFull(userOf(request), sheetId);
  }

  @RequirePermission('sheet:write')
  @Put('sheets/:id')
  @ApiOperation({
    summary:
      'Full replace of a DRAFT or ACTIVE sheet with optimistic concurrency. ARCHIVED is read only.',
  })
  @ApiOkResponse({ type: SheetDto })
  update(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sheetId: string,
    @Body() body: UpdateSheetDto,
  ): Promise<Sheet> {
    return this.sheets.update(userOf(request), sheetId, body);
  }

  @RequirePermission('sheet:activate')
  @Post('sheets/:id/activate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Activates the sheet and archives the current active one (RN08, RN09).',
  })
  @ApiOkResponse({ type: SheetDto })
  activate(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sheetId: string,
  ): Promise<Sheet> {
    return this.sheets.activate(userOf(request), sheetId);
  }

  @RequirePermission('sheet:activate')
  @Post('sheets/:id/archive')
  @HttpCode(200)
  @ApiOperation({ summary: 'Archives the active sheet. The client then has no active sheet.' })
  @ApiOkResponse({ type: SheetDto })
  archive(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sheetId: string,
  ): Promise<Sheet> {
    return this.sheets.archive(userOf(request), sheetId);
  }

  @RequirePermission('sheet:write')
  @Post('sheets/:id/duplicate')
  @HttpCode(201)
  @ApiOperation({ summary: 'Copies the sheet as a DRAFT for the same or another client (RN12).' })
  @ApiCreatedResponse({ type: SheetDto })
  duplicate(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sheetId: string,
    @Query() query: DuplicateSheetQueryDto,
  ): Promise<Sheet> {
    return this.sheets.duplicate(userOf(request), sheetId, query.clientId);
  }

  @RequirePermission('sheet:write')
  @Delete('sheets/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Deletes a DRAFT. Other states answer 409.' })
  async remove(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) sheetId: string,
  ): Promise<void> {
    await this.sheets.remove(userOf(request), sheetId);
  }
}
