import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import { Role } from '../../generated/prisma/enums.js';
import {
  CreateSubmissionDto,
  SubmissionActionNoteDto,
  UpdateSubmissionDto,
  UploadVersionBodyDto,
} from './dto/submission.dto.js';
import { SubmissionsService } from './submissions.service.js';

interface UploadedPdfFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

@Controller('submissions')
@UseGuards(JwtAuthGuard)
export class SubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Get()
  @UseGuards(RolesGuard)
  @Roles(Role.AUTHOR, Role.ADMIN)
  listMine(@CurrentUser() user: AuthUser) {
    return this.submissionsService.listMine(user);
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(Role.AUTHOR, Role.ADMIN)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSubmissionDto) {
    return this.submissionsService.create(user, dto);
  }

  @Get(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.AUTHOR, Role.ADMIN)
  getOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.submissionsService.getByIdForAuthor(user, id);
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.AUTHOR, Role.ADMIN)
  updateDraft(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateSubmissionDto,
  ) {
    return this.submissionsService.updateDraft(user, id, dto);
  }

  @Post(':id/files')
  @UseGuards(RolesGuard)
  @Roles(Role.AUTHOR, Role.ADMIN)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 21 * 1024 * 1024 },
    }),
  )
  uploadFile(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @UploadedFile() file: UploadedPdfFile | undefined,
    @Body() body: UploadVersionBodyDto,
  ) {
    return this.submissionsService.uploadFile(user, id, file, body.responseNote);
  }

  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RolesGuard)
  @Roles(Role.AUTHOR, Role.ADMIN)
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SubmissionActionNoteDto,
  ) {
    return this.submissionsService.submit(user, id, dto.note);
  }

  @Post(':id/resubmit')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RolesGuard)
  @Roles(Role.AUTHOR, Role.ADMIN)
  resubmit(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SubmissionActionNoteDto,
  ) {
    return this.submissionsService.resubmit(user, id, dto.note);
  }

  @Post(':id/withdraw')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RolesGuard)
  @Roles(Role.AUTHOR, Role.ADMIN)
  withdraw(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SubmissionActionNoteDto,
  ) {
    return this.submissionsService.withdraw(user, id, dto.note);
  }

  @Get(':id/versions/:n/pdf')
  getVersionPdfUrl(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('n', ParseIntPipe) n: number,
  ) {
    return this.submissionsService.getVersionPdfUrl(user, id, n);
  }
}
