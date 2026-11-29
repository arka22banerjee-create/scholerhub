import { Module } from '@nestjs/common';
import { AuthorsController } from './authors.controller.js';
import { LibraryController } from './library.controller.js';
import { LibraryService } from './library.service.js';

@Module({
  controllers: [LibraryController, AuthorsController],
  providers: [LibraryService],
  exports: [LibraryService],
})
export class LibraryModule {}
