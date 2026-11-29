import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import { CatalogueService } from './catalogue.service.js';

@Controller()
export class CatalogueController {
  constructor(private readonly catalogueService: CatalogueService) {}

  @Get('home')
  getHome() {
    return this.catalogueService.getHome();
  }

  @Get('venues')
  getVenues() {
    return this.catalogueService.getVenues();
  }

  @Get('venues/:slug')
  getVenueBySlug(@Param('slug') slug: string) {
    return this.catalogueService.getVenueBySlug(slug);
  }

  @Get('issues/:id')
  getIssueById(@Param('id') id: string) {
    return this.catalogueService.getIssueById(id);
  }

  @Get('subjects')
  getSubjects() {
    return this.catalogueService.getSubjects();
  }

  @Get('articles/:id')
  @UseGuards(OptionalJwtAuthGuard)
  getArticleById(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser | undefined,
    @Query('countView') countView?: string,
  ) {
    return this.catalogueService.getArticleById(id, user, countView !== 'false');
  }
}
