import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles, VenueScope } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import { Role } from '../../generated/prisma/enums.js';
import {
  CreateIssueDto,
  DecisionSubmissionDto,
  PublishSubmissionDto,
  ResumeSubmissionDto,
  ScreenSubmissionDto,
} from './dto/editor.dto.js';
import { EditorService } from './editor.service.js';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.EDITOR)
export class EditorController {
  constructor(private readonly editorService: EditorService) {}

  @Get('editor/venues')
  listEditorVenues(@CurrentUser() user: AuthUser) {
    return this.editorService.listEditorVenues(user);
  }

  @Post('issues')
  @VenueScope('venueId')
  createIssue(@CurrentUser() user: AuthUser, @Body() dto: CreateIssueDto) {
    return this.editorService.createIssue(user, dto);
  }

  @Post('submissions/:id/screen')
  @HttpCode(HttpStatus.OK)
  screen(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ScreenSubmissionDto,
  ) {
    return this.editorService.screen(user, id, dto);
  }

  @Post('submissions/:id/resume')
  @HttpCode(HttpStatus.OK)
  resume(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ResumeSubmissionDto,
  ) {
    return this.editorService.resume(user, id, dto.note);
  }

  @Post('submissions/:id/decision')
  @HttpCode(HttpStatus.OK)
  decision(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: DecisionSubmissionDto,
  ) {
    return this.editorService.decision(user, id, dto);
  }

  @Post('submissions/:id/publish')
  @HttpCode(HttpStatus.OK)
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: PublishSubmissionDto,
  ) {
    return this.editorService.publish(user, id, dto);
  }
}
