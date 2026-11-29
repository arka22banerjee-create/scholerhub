import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { VenueType } from '../../../generated/prisma/enums.js';

export class CreateReadingListDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;
}

export class UpdateReadingListDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;
}

export class AddListItemDto {
  @IsUUID()
  articleId: string;
}

export class SavedSearchQueryPayloadDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(2100)
  yearFrom?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(2100)
  yearTo?: number;

  @IsOptional()
  @IsEnum(VenueType)
  type?: VenueType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  venue?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  subject?: string;

  @IsOptional()
  @IsBoolean()
  openAccess?: boolean;
}

export class CreateSavedSearchDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;

  @ValidateNested()
  @Type(() => SavedSearchQueryPayloadDto)
  query: SavedSearchQueryPayloadDto;
}

export class FollowAuthorDto {
  @IsUUID()
  authorId: string;
}
