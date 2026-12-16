import { Module } from '@nestjs/common';
import { RevisionService } from './revision.service';

@Module({
  providers: [RevisionService],
  exports: [RevisionService],
})
export class RevisionModule {}
