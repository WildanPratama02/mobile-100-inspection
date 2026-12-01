import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module';
import { ShasAdminController, ShasController } from './shas.controller';
import { ShasService } from './shas.service';

/**
 * `ShasModule` of doc 03 §5.1 (ADR-028): the SHAS of a PO for tablets (doc 04 §3.5) and its administration
 * (doc 04 §8.3). `AppModule` imports it before `AdminModule`, so its `/admin/shas` routes come before the generic
 * master-data routes.
 */
@Module({
  imports: [MasterDataModule],
  controllers: [ShasController, ShasAdminController],
  providers: [ShasService],
})
export class ShasModule {}
