import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ScreenSubmissionDto {
  @IsEnum(['start_review', 'reject'])
  action: 'start_review' | 'reject';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class DecisionSubmissionDto {
  @IsEnum(['accept', 'revise', 'reject'])
  decision: 'accept' | 'revise' | 'reject';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class ResumeSubmissionDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class PublishSubmissionDto {
  @IsUUID()
  issueId: string;

  @IsBoolean()
  openAccess: boolean;
}

export class CreateIssueDto {
  @IsUUID()
  venueId: string;

  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(2100)
  year: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  volume: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  number: number;

  @IsOptional()
  @IsDateString()
  publishedAt?: string;
}
