import { Module } from '@nestjs/common';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';
import { LocalDiskStorageService } from './local-disk-storage.service.js';
import { STORAGE_SERVICE } from './storage.interface.js';

@Module({
  controllers: [FilesController],
  providers: [
    FilesService,
    {
      provide: STORAGE_SERVICE,
      useClass: LocalDiskStorageService,
    },
  ],
  exports: [FilesService, STORAGE_SERVICE],
})
export class FilesModule {}
