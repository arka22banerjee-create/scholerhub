import { VenueType } from '../../generated/prisma/enums.js';
import {
  type CitableArticle,
  escapeBibtex,
  formatBibtex,
  formatCitationBatch,
  formatPlainText,
  formatRis,
} from './citations.service.js';

const SAMPLE_ARTICLE: CitableArticle = {
  id: '12345678-1234-4123-8123-1234567890ab',
  title: '100% Optimal {Graph} & Flow #1: A_B ~ $x$ ^ \\Test',
  doiSample: '10.0000/scholarhub.2025.0042',
  publishedAt: new Date('2025-05-15T00:00:00Z'),
  authors: [
    { name: 'Amina Patel', position: 1 },
    { name: 'Henrik Bergstrom', position: 2 },
  ],
  issue: {
    year: 2025,
    volume: 4,
    number: 2,
    venue: {
      name: 'Journal of Computational Systems & Methods',
      type: VenueType.journal,
    },
  },
};

describe('Citations formatting and escaping', () => {
  it('escapes BibTeX special characters without double-escaping', () => {
    expect(escapeBibtex('A \\ B {C} & 50% $x$ #1 _2 ~ ^')).toBe(
      'A \\textbackslash{} B \\{C\\} \\& 50\\% \\$x\\$ \\#1 \\_2 \\textasciitilde{} \\textasciicircum{}',
    );
  });

  it('matches BibTeX snapshot', () => {
    expect(formatBibtex(SAMPLE_ARTICLE)).toMatchInlineSnapshot(`
      "@article{patel2025123456,
        title = {100\\% Optimal \\{Graph\\} \\& Flow \\#1: A\\_B \\textasciitilde{} \\$x\\$ \\textasciicircum{} \\textbackslash{}Test},
        author = {Amina Patel and Henrik Bergstrom},
        journal = {Journal of Computational Systems \\& Methods},
        year = {2025},
        volume = {4},
        number = {2},
        note = {Sample DOI: 10.0000/scholarhub.2025.0042}
      }"
    `);
  });

  it('matches RIS snapshot', () => {
    expect(formatRis(SAMPLE_ARTICLE)).toMatchInlineSnapshot(`
      "TY  - JOUR
      TI  - 100% Optimal {Graph} & Flow #1: A_B ~ $x$ ^ \\Test
      AU  - Amina Patel
      AU  - Henrik Bergstrom
      JO  - Journal of Computational Systems & Methods
      PY  - 2025
      VL  - 4
      IS  - 2
      N1  - Sample DOI: 10.0000/scholarhub.2025.0042
      ER  - "
    `);
  });

  it('matches plain text and conference batch snapshots', () => {
    expect(formatPlainText(SAMPLE_ARTICLE)).toMatchInlineSnapshot(
      `"Amina Patel, Henrik Bergstrom (2025). 100% Optimal {Graph} & Flow #1: A_B ~ $x$ ^ \\Test. Journal of Computational Systems & Methods, 4(2). Sample DOI: 10.0000/scholarhub.2025.0042"`,
    );

    const confArticle: CitableArticle = {
      ...SAMPLE_ARTICLE,
      id: 'abcdef12-1234-4123-8123-1234567890ab',
      title: 'Edge Consensus Study',
      issue: {
        year: 2024,
        volume: 3,
        number: 1,
        venue: {
          name: 'ICDI Proceedings',
          type: VenueType.conference,
        },
      },
    };

    expect(formatCitationBatch([SAMPLE_ARTICLE, confArticle], 'bibtex')).toContain('@inproceedings{');
  });
});
