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
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Client, ClientExport, ClientPage, ModalityChange } from '@personallife/contracts';
import { RequirePermission } from '../authz/decorators';
import type { RequestWithPrincipal, UserPrincipal } from '../authz/principal';
import { ProblemDetailsDto } from '../common/response-dtos';
import { ClientsService } from './clients.service';
import {
  ChangeModalityDto,
  ClientDto,
  ClientExportDto,
  ClientPageDto,
  CreateClientDto,
  ListClientsQueryDto,
  ModalityChangeDto,
  UpdateClientDto,
  UpdateEntitlementsDto,
} from './dto';

function userOf(request: RequestWithPrincipal): UserPrincipal {
  if (request.principal?.kind !== 'user') throw new Error('User principal expected');
  return request.principal;
}

/**
 * Trainer routes of the clients (section 7.4). `PUT /v1/clients/:id/pin` and `POST /v1/clients/:id/link`
 * live in the magic-links module. The guard checks the permission; the service checks the ownership.
 */
@ApiTags('clients')
@ApiBearerAuth()
@ApiResponse({
  status: 'default',
  description: 'Error (RFC 9457 Problem Details)',
  type: ProblemDetailsDto,
})
@Controller('v1/clients')
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @RequirePermission('client:write')
  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Creates a client with its modality (RN23). 409 PLAN_LIMIT_REACHED when the plan limit is reached (RN36).',
  })
  @ApiCreatedResponse({ type: ClientDto })
  create(@Req() request: RequestWithPrincipal, @Body() body: CreateClientDto): Promise<Client> {
    return this.clients.create(userOf(request), body);
  }

  @RequirePermission('client:read:own')
  @Get()
  @ApiOperation({
    summary: 'Lists the clients the user may see, ordered by name (cursor pagination).',
  })
  @ApiOkResponse({ type: ClientPageDto })
  list(
    @Req() request: RequestWithPrincipal,
    @Query() query: ListClientsQueryDto,
  ): Promise<ClientPage> {
    return this.clients.list(userOf(request), query);
  }

  @RequirePermission('client:read:own')
  @Get(':id')
  @ApiOkResponse({ type: ClientDto })
  get(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Client> {
    return this.clients.get(userOf(request), id);
  }

  @RequirePermission('client:write')
  @Put(':id')
  @ApiOperation({
    summary: 'Updates the client. Optimistic `version`: 409 VERSION_CONFLICT when stale.',
  })
  @ApiOkResponse({ type: ClientDto })
  update(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateClientDto,
  ): Promise<Client> {
    return this.clients.update(userOf(request), id, body);
  }

  @RequirePermission('client:write')
  @Put(':id/modality')
  @ApiOperation({ summary: 'Changes the modality and records the change (RN24).' })
  @ApiOkResponse({ type: ClientDto })
  changeModality(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChangeModalityDto,
  ): Promise<Client> {
    return this.clients.changeModality(userOf(request), id, body);
  }

  @RequirePermission('client:read:own')
  @Get(':id/modality-history')
  @ApiOkResponse({ type: ModalityChangeDto, isArray: true })
  modalityHistory(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ModalityChange[]> {
    return this.clients.modalityHistory(userOf(request), id);
  }

  @RequirePermission('client:entitlements:write')
  @Put(':id/entitlements')
  @ApiOperation({ summary: 'Turns the assessment entitlements on or off (RN29, RN30).' })
  @ApiOkResponse({ type: ClientDto })
  updateEntitlements(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateEntitlementsDto,
  ): Promise<Client> {
    return this.clients.updateEntitlements(userOf(request), id, body);
  }

  @RequirePermission('client:export')
  @Get(':id/export')
  @ApiOperation({ summary: 'LGPD: exports all data of the client as JSON (audited).' })
  @ApiOkResponse({ type: ClientExportDto })
  exportClient(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ClientExport> {
    return this.clients.export(userOf(request), id);
  }

  @RequirePermission('client:delete')
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'LGPD: soft delete. Revokes the links; the anonymization script removes the data later.',
  })
  @ApiNoContentResponse()
  async remove(
    @Req() request: RequestWithPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.clients.softDelete(userOf(request), id);
  }
}
