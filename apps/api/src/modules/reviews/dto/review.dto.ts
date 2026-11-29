import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { InviteStatus, Recommendation } from '../../../generated/prisma/enums.js';

export class CreateInvitationDto {
  @IsEmail()
  reviewerEmail: string;

  @IsDateString()
  dueAt: string;
}

export class UpdateReviewDto {
  @IsOptional()
  @IsEnum([InviteStatus.accepted, InviteStatus.declined])
  inviteStatus?: 'accepted' | 'declined';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  score?: number;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  comments?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  privateNote?: string;

  @IsOptional()
  @IsEnum(Recommendation)
  recommendation?: Recommendation;

  @IsOptional()
  @IsBoolean()
  submit?: boolean;
}
