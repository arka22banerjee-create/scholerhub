import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { SubmissionWorkflowService } from './submission-workflow.service.js';
import { SubmissionsController } from './submissions.controller.js';
import { SubmissionsService } from './submissions.service.js';

@Module({
  imports: [FilesModule],
  controllers: [SubmissionsController],
  providers: [SubmissionWorkflowService, SubmissionsService],
  exports: [SubmissionWorkflowService, SubmissionsService],
})
export class SubmissionsModule {}
