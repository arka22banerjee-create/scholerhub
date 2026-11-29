import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { VenueType } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';

export type CitationFormat = 'bibtex' | 'ris' | 'text';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BIBTEX_ESCAPE_MAP: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '&': '\\&',
  '%': '\\%',
  '$': '\\$',
  '#': '\\#',
  _: '\\_',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
};

export function escapeBibtex(value: string): string {
  return value.replace(/[\\{}&%$#_~^]/g, (ch) => BIBTEX_ESCAPE_MAP[ch] ?? ch);
}

export interface CitableArticle {
  id: string;
  title: string;
  doiSample: string;
  publishedAt: Date;
  authors: Array<{ name: string; position: number }>;
  issue: {
    year: number;
    volume: number;
    number: number;
    venue: {
      name: string;
      type: VenueType;
    };
  };
}

export function formatBibtex(article: CitableArticle): string {
  const firstAuthor = article.authors[0]?.name ?? 'unknown';
  const lastWord = firstAuthor
    .split(/\s+/)
    .pop()
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'author';
  const key = `${lastWord}${article.issue.year}${article.id.slice(0, 6)}`;
  const entryType = article.issue.venue.type === 'conference' ? 'inproceedings' : 'article';
  const venueField = article.issue.venue.type === 'conference' ? 'booktitle' : 'journal';
  const authors = article.authors.map((a) => escapeBibtex(a.name)).join(' and ');

  return [
    `@${entryType}{${key},`,
    `  title = {${escapeBibtex(article.title)}},`,
    `  author = {${authors}},`,
    `  ${venueField} = {${escapeBibtex(article.issue.venue.name)}},`,
    `  year = {${article.issue.year}},`,
    `  volume = {${article.issue.volume}},`,
    `  number = {${article.issue.number}},`,
    `  note = {Sample DOI: ${escapeBibtex(article.doiSample)}}`,
    `}`,
  ].join('\n');
}

export function formatRis(article: CitableArticle): string {
  const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
  const lines = [
    `TY  - ${article.issue.venue.type === 'conference' ? 'CONF' : 'JOUR'}`,
    `TI  - ${clean(article.title)}`,
    ...article.authors.map((a) => `AU  - ${clean(a.name)}`),
    `${article.issue.venue.type === 'conference' ? 'T2' : 'JO'}  - ${clean(article.issue.venue.name)}`,
    `PY  - ${article.issue.year}`,
    `VL  - ${article.issue.volume}`,
    `IS  - ${article.issue.number}`,
    `N1  - Sample DOI: ${clean(article.doiSample)}`,
    'ER  - ',
  ];
  return lines.join('\n');
}

export function formatPlainText(article: CitableArticle): string {
  const authors = article.authors.map((a) => a.name).join(', ');
  return `${authors} (${article.issue.year}). ${article.title}. ${article.issue.venue.name}, ${article.issue.volume}(${article.issue.number}). Sample DOI: ${article.doiSample}`;
}

export function formatCitationBatch(articles: CitableArticle[], format: CitationFormat): string {
  if (format === 'bibtex') {
    return articles.map(formatBibtex).join('\n\n');
  }
  if (format === 'ris') {
    return articles.map(formatRis).join('\n');
  }
  return articles.map(formatPlainText).join('\n\n');
}

@Injectable()
export class CitationsService {
  constructor(private readonly prisma: PrismaService) {}

  parseFormat(raw?: string): CitationFormat {
    const format = (raw ?? 'bibtex').toLowerCase();
    if (format === 'bibtex' || format === 'ris' || format === 'text') {
      return format;
    }
    throw new BadRequestException({
      code: 'INVALID_CITATION_FORMAT',
      message: 'Format must be one of: bibtex, ris, text',
      details: { format: raw },
    });
  }

  private async loadArticles(ids: string[]): Promise<CitableArticle[]> {
    return this.prisma.article.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        title: true,
        doiSample: true,
        publishedAt: true,
        authors: {
          orderBy: { position: 'asc' },
          select: { name: true, position: true },
        },
        issue: {
          select: {
            year: true,
            volume: true,
            number: true,
            venue: {
              select: {
                name: true,
                type: true,
              },
            },
          },
        },
      },
    });
  }

  async exportSingle(id: string, rawFormat?: string): Promise<{ content: string; format: CitationFormat }> {
    const format = this.parseFormat(rawFormat);
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException({
        code: 'ARTICLE_NOT_FOUND',
        message: 'Article not found',
        details: { id },
      });
    }

    const items = await this.loadArticles([id]);
    const article = items[0];
    if (!article) {
      throw new NotFoundException({
        code: 'ARTICLE_NOT_FOUND',
        message: 'Article not found',
        details: { id },
      });
    }

    return {
      format,
      content: formatCitationBatch([article], format),
    };
  }

  async exportBulk(idsParam: string | undefined, rawFormat?: string): Promise<{ content: string; format: CitationFormat }> {
    const format = this.parseFormat(rawFormat);
    const ids = (idsParam ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (ids.length === 0) {
      throw new BadRequestException({
        code: 'MISSING_CITATION_IDS',
        message: 'Provide at least one article id in ids',
        details: {},
      });
    }
    if (ids.length > 20) {
      throw new BadRequestException({
        code: 'TOO_MANY_CITATIONS',
        message: 'Bulk citation export supports at most 20 articles',
        details: { count: ids.length, max: 20 },
      });
    }
    if (ids.some((id) => !UUID_REGEX.test(id))) {
      throw new BadRequestException({
        code: 'INVALID_CITATION_IDS',
        message: 'All citation ids must be valid UUIDs',
        details: {},
      });
    }

    const found = await this.loadArticles(ids);
    const byId = new Map(found.map((a) => [a.id, a]));
    const ordered = ids.map((id) => byId.get(id)).filter((a): a is CitableArticle => Boolean(a));

    if (ordered.length === 0) {
      throw new NotFoundException({
        code: 'ARTICLE_NOT_FOUND',
        message: 'No matching articles found',
        details: {},
      });
    }

    return {
      format,
      content: formatCitationBatch(ordered, format),
    };
  }
}
