import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import { Role } from '../../generated/prisma/enums.js';
import { CreateInvitationDto, UpdateReviewDto } from './dto/review.dto.js';
import { ReviewsService } from './reviews.service.js';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get('editor/submissions')
  @Roles(Role.EDITOR)
  listEditorSubmissions(@CurrentUser() user: AuthUser) {
    return this.reviewsService.listEditorSubmissions(user);
  }

  @Post('submissions/:id/invitations')
  @Roles(Role.EDITOR)
  inviteReviewer(
    @CurrentUser() user: AuthUser,
    @Param('id') submissionId: string,
    @Body() dto: CreateInvitationDto,
  ) {
    return this.reviewsService.inviteReviewer(user, submissionId, dto);
  }

  @Get('reviews')
  @Roles(Role.REVIEWER)
  listMyReviews(@CurrentUser() user: AuthUser) {
    return this.reviewsService.listMyReviews(user);
  }

  @Get('reviews/:id')
  @Roles(Role.REVIEWER)
  getMyReview(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reviewsService.getMyReviewById(user, id);
  }

  @Patch('reviews/:id')
  @Roles(Role.REVIEWER)
  updateMyReview(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateReviewDto,
  ) {
    return this.reviewsService.updateMyReview(user, id, dto);
  }
}
