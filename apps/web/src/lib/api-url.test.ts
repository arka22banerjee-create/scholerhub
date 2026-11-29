import { describe, expect, it } from 'vitest';
import { buildApiUrl } from './api-url';

describe('buildApiUrl', () => {
  it('prefixes paths with /api/v1', () => {
    expect(buildApiUrl('/health')).toBe('/api/v1/health');
    expect(buildApiUrl('articles')).toBe('/api/v1/articles');
  });
});
