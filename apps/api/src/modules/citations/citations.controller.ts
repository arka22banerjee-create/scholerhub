import { Controller, Get, Header, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { type CitationFormat, CitationsService } from './citations.service.js';

const CONTENT_TYPES: Record<CitationFormat, string> = {
  bibtex: 'application/x-bibtex; charset=utf-8',
  ris: 'application/x-research-info-systems; charset=utf-8',
  text: 'text/plain; charset=utf-8',
};

const EXTENSIONS: Record<CitationFormat, string> = {
  bibtex: 'bib',
  ris: 'ris',
  text: 'txt',
};

@Controller()
export class CitationsController {
  constructor(private readonly citationsService: CitationsService) {}

  @Get('articles/:id/citation')
  @Header('Cache-Control', 'no-store')
  async exportSingle(
    @Param('id') id: string,
    @Query('format') format: string | undefined,
    @Query('download') download: string | undefined,
    @Res() res: Response,
  ) {
    const result = await this.citationsService.exportSingle(id, format);
    res.setHeader('Content-Type', CONTENT_TYPES[result.format]);
    if (download === '1' || download === 'true') {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="citation-${id.slice(0, 8)}.${EXTENSIONS[result.format]}"`,
      );
    }
    res.send(result.content);
  }

  @Get('citations')
  @Header('Cache-Control', 'no-store')
  async exportBulk(
    @Query('ids') ids: string | undefined,
    @Query('format') format: string | undefined,
    @Query('download') download: string | undefined,
    @Res() res: Response,
  ) {
    const result = await this.citationsService.exportBulk(ids, format);
    res.setHeader('Content-Type', CONTENT_TYPES[result.format]);
    if (download === '1' || download === 'true') {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="scholarhub-citations.${EXTENSIONS[result.format]}"`,
      );
    }
    res.send(result.content);
  }
}
