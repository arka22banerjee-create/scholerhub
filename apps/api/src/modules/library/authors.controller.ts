import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import { LibraryService } from './library.service.js';

@Controller('authors')
export class AuthorsController {
  constructor(private readonly libraryService: LibraryService) {}

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  getAuthorProfile(@Param('id') id: string, @CurrentUser() user: AuthUser | undefined) {
    return this.libraryService.getAuthorProfile(id, user);
  }
}
