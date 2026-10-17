import { Module } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { AnamnesisClientData } from '../anamnesis/anamnesis-client-data';
import { AnamnesisModule } from '../anamnesis/anamnesis.module';
import { AssessmentsClientData } from '../assessments/assessments-client-data';
import { ClientExportRegistry } from '../clients/client-export';
import { ClientPurgeRegistry } from '../clients/client-purge';
import { ClientsModule } from '../clients/clients.module';
import { MediaModule } from '../media/media.module';
import { TrainingLogsClientData } from '../training-logs/training-logs-client-data';
import { WorkoutSheetsClientData } from '../workout-sheets/workout-sheets-client-data';

/**
 * LGPD wiring (section 9, A1/S1). It registers one export contributor and one purger for each module that
 * owns data of a client. The clients module never imports the feature modules, and the feature modules
 * never import the clients module: this module is the only place that knows both sides.
 */
@Module({
  imports: [ClientsModule, AnamnesisModule, MediaModule],
  providers: [
    AnamnesisClientData,
    AssessmentsClientData,
    WorkoutSheetsClientData,
    TrainingLogsClientData,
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
  ) {}

  onModuleInit(): void {
    for (const module of [this.anamneses, this.assessments, this.sheets, this.sessions]) {
      this.exports.register(module);
      this.purgers.register(module);
    }
  }
}
