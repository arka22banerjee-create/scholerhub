import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import {
  AddListItemDto,
  CreateReadingListDto,
  CreateSavedSearchDto,
  FollowAuthorDto,
  UpdateReadingListDto,
} from './dto/library.dto.js';
import { LibraryService } from './library.service.js';

@Controller('me')
@UseGuards(JwtAuthGuard)
export class LibraryController {
  constructor(private readonly libraryService: LibraryService) {}

  @Get('lists')
  listReadingLists(@CurrentUser() user: AuthUser) {
    return this.libraryService.listReadingLists(user.id);
  }

  @Post('lists')
  createReadingList(@CurrentUser() user: AuthUser, @Body() dto: CreateReadingListDto) {
    return this.libraryService.createReadingList(user.id, dto.name);
  }

  @Get('lists/:id')
  getReadingList(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.libraryService.getReadingList(user.id, id);
  }

  @Patch('lists/:id')
  updateReadingList(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateReadingListDto,
  ) {
    return this.libraryService.updateReadingList(user.id, id, dto.name);
  }

  @Delete('lists/:id')
  deleteReadingList(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.libraryService.deleteReadingList(user.id, id);
  }

  @Post('lists/:id/items')
  addListItem(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AddListItemDto,
  ) {
    return this.libraryService.addListItem(user.id, id, dto.articleId);
  }

  @Delete('lists/:id/items/:articleId')
  removeListItem(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('articleId') articleId: string,
  ) {
    return this.libraryService.removeListItem(user.id, id, articleId);
  }

  @Get('searches')
  listSavedSearches(@CurrentUser() user: AuthUser) {
    return this.libraryService.listSavedSearches(user.id);
  }

  @Post('searches')
  createSavedSearch(@CurrentUser() user: AuthUser, @Body() dto: CreateSavedSearchDto) {
    return this.libraryService.createSavedSearch(user.id, dto);
  }

  @Delete('searches/:id')
  deleteSavedSearch(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.libraryService.deleteSavedSearch(user.id, id);
  }

  @Get('follows')
  listFollows(@CurrentUser() user: AuthUser) {
    return this.libraryService.listFollows(user.id);
  }

  @Post('follows')
  followAuthor(@CurrentUser() user: AuthUser, @Body() dto: FollowAuthorDto) {
    return this.libraryService.followAuthor(user.id, dto.authorId);
  }

  @Delete('follows/:authorId')
  unfollowAuthor(@CurrentUser() user: AuthUser, @Param('authorId') authorId: string) {
    return this.libraryService.unfollowAuthor(user.id, authorId);
  }
}
