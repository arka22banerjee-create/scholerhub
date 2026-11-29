import { Global, Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { JobsService } from './jobs.service.js';

@Global()
@Module({
  imports: [FilesModule],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule {}
