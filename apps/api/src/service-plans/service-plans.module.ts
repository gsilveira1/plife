import { Module } from '@nestjs/common';
import { ClientsRepository } from '../clients/clients.repository';
import { ClientServicePlansController } from './client-service-plans.controller';
import { ClientServicePlansService } from './client-service-plans.service';
import { ServicePlanPolicy } from './service-plan.policy';
import { ServicePlansController } from './service-plans.controller';
import { ServicePlansRepository } from './service-plans.repository';
import { ServicePlansService } from './service-plans.service';

/**
 * Service plans of the trainer (patch 2, section 16.1). `AuditModule` and `CommonModule` (the clock) are
 * global. The module provides the stateless `ClientsRepository` for the client lookup of the ownership
 * policy, so it does not import `ClientsModule` (the feature modules never import it, see
 * `ClientDataModule`). `ClientDataModule` registers `ServicePlansClientData` for the LGPD export.
 */
@Module({
  controllers: [ServicePlansController, ClientServicePlansController],
  providers: [
    ServicePlansService,
    ClientServicePlansService,
    ServicePlansRepository,
    ServicePlanPolicy,
    ClientsRepository,
  ],
})
export class ServicePlansModule {}
