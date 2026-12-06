import { Module } from '@nestjs/common';
import { InspectionReportsController } from './inspection-reports.controller';
import { InspectionReportsService } from './inspection-reports.service';
import { PrismaModule } from '../prisma/prisma.module';
import { FilesService } from '../files/files.service';
import { RevisionModule } from '../revision/revision.module';
import { ReportDeletionService } from './report-deletion.service';
import { FieldImagesService } from './field-images.service';

@Module({
  imports: [PrismaModule, RevisionModule],
  controllers: [InspectionReportsController],
  providers: [
    InspectionReportsService,
    FilesService,
    ReportDeletionService,
    FieldImagesService,
  ],
  exports: [InspectionReportsService],
})
export class InspectionReportsModule {}
