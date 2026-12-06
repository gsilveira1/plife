import { Module } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { AnamnesisClientData } from '../anamnesis/anamnesis-client-data';
import { AnamnesisModule } from '../anamnesis/anamnesis.module';
import { AssessmentsClientData } from '../assessments/assessments-client-data';
import { ClientExportRegistry } from '../clients/client-export';
import { ClientPurgeRegistry } from '../clients/client-purge';
import { ClientsModule } from '../clients/clients.module';
import { MediaModule } from '../media/media.module';
import { NoticesClientData } from '../notices/notices-client-data';
import { ServicePlansClientData } from '../service-plans/service-plans-client-data';
import { ServicePlansRepository } from '../service-plans/service-plans.repository';
import { TrainingLogsClientData } from '../training-logs/training-logs-client-data';
import { WorkoutSheetsClientData } from '../workout-sheets/workout-sheets-client-data';

/**
 * LGPD wiring (section 9, A1/S1). It registers one export contributor and one purger for each module that
 * owns data of a client. The clients module never imports the feature modules, and the feature modules
 * never import the clients module: this module is the only place that knows both sides.
 * The service plans give an export contributor only: their rows hold no personal data, so they have no
 * purger. This module provides `ServicePlansRepository` itself, so it does not mount the service plan
 * routes. The notices give a purger only: a notice has no personal data to export, but the anonymization
 * deletes the notices of the client (notices plan, step 3).
 */
@Module({
  imports: [ClientsModule, AnamnesisModule, MediaModule],
  providers: [
    AnamnesisClientData,
    AssessmentsClientData,
    WorkoutSheetsClientData,
    TrainingLogsClientData,
    ServicePlansRepository,
    ServicePlansClientData,
    NoticesClientData,
  ],
})
export class ClientDataModule implements OnModuleInit {
  constructor(
    private readonly exports: ClientExportRegistry,
    private readonly purgers: ClientPurgeRegistry,
    private readonly anamneses: AnamnesisClientData,
    private readonly assessments: AssessmentsClientData,
    private readonly sheets: WorkoutSheetsClientData,
    private readonly sessions: TrainingLogsClientData,
    private readonly servicePlans: ServicePlansClientData,
    private readonly notices: NoticesClientData,
  ) {}

  onModuleInit(): void {
    for (const module of [this.anamneses, this.assessments, this.sheets, this.sessions]) {
      this.exports.register(module);
      this.purgers.register(module);
    }
    this.exports.register(this.servicePlans);
    this.purgers.register(this.notices);
  }
}
