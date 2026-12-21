import { describe, expect, it } from 'vitest';
import { backendProjectRef } from '../backendProjectRef.js';

describe('backend project lineage', () => {
  it('preserves the production lineage from the old and new approved URLs', () => {
    expect(backendProjectRef('https://yjhhhmjgsmyzyymvixot.supabase.co')).toBe('yjhhhmjgsmyzyymvixot');
    expect(backendProjectRef('https://erp-api.the-breakery.com/')).toBe('yjhhhmjgsmyzyymvixot');
    expect(backendProjectRef('https://ikcyvlovptebroadgtvd.supabase.co')).toBe('ikcyvlovptebroadgtvd');
  });
  it.each([
    'http://erp-api.the-breakery.com', 'https://erp-api.the-breakery.com:444',
    'https://erp-api.the-breakery.com.evil.invalid', 'https://yjhhhmjgsmyzyymvixot.evil.invalid',
    'https://erp-api.the-breakery.com@evil.invalid', 'https://evil@erp-api.the-breakery.com',
    'https://erp-api.the-breakery.com/api', 'https://erp-api.the-breakery.com/?env=dev',
    'http://localhost:54321', 'not a url',
  ])('does not assign the production lineage to %s', (url) => {
    expect(backendProjectRef(url)).toBe('');
  });
});
