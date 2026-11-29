import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export type AdvancedField = 'title' | 'author' | 'abstract' | 'keywords' | 'fullText';
export type BooleanOperator = 'AND' | 'OR' | 'NOT';

export class AdvancedSearchRowDto {
  @IsEnum(['title', 'author', 'abstract', 'keywords', 'fullText'])
  field: AdvancedField;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  term: string;

  @IsEnum(['AND', 'OR', 'NOT'])
  operator: BooleanOperator;
}

export class AdvancedSearchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AdvancedSearchRowDto)
  rows: AdvancedSearchRowDto[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number = 1;
}
