import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import { Role } from '../../generated/prisma/enums.js';
import { AdminService } from './admin.service.js';
import {
  AdminCreateSubjectDto,
  AdminCreateUserDto,
  AdminCreateVenueDto,
  AdminUpdateSubjectDto,
  AdminUpdateUserDto,
  AdminUpdateVenueDto,
  AdminUsersQueryDto,
} from './dto/admin.dto.js';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('stats')
  getStats() {
    return this.adminService.getStats();
  }

  @Get('users')
  listUsers(@Query() query: AdminUsersQueryDto) {
    return this.adminService.listUsers(query);
  }

  @Post('users')
  createUser(@CurrentUser() actor: AuthUser, @Body() dto: AdminCreateUserDto) {
    return this.adminService.createUser(actor.id, dto);
  }

  @Patch('users/:id')
  updateUser(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() dto: AdminUpdateUserDto,
  ) {
    return this.adminService.updateUser(actor.id, id, dto);
  }

  @Get('venues')
  listVenues() {
    return this.adminService.listVenues();
  }

  @Post('venues')
  createVenue(@CurrentUser() actor: AuthUser, @Body() dto: AdminCreateVenueDto) {
    return this.adminService.createVenue(actor.id, dto);
  }

  @Patch('venues/:id')
  updateVenue(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() dto: AdminUpdateVenueDto,
  ) {
    return this.adminService.updateVenue(actor.id, id, dto);
  }

  @Get('subjects')
  listSubjects() {
    return this.adminService.listSubjects();
  }

  @Post('subjects')
  createSubject(@CurrentUser() actor: AuthUser, @Body() dto: AdminCreateSubjectDto) {
    return this.adminService.createSubject(actor.id, dto);
  }

  @Patch('subjects/:id')
  updateSubject(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() dto: AdminUpdateSubjectDto,
  ) {
    return this.adminService.updateSubject(actor.id, id, dto);
  }
}
