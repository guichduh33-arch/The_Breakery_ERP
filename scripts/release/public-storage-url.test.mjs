import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicStorageSignedUrl } from '../../supabase/functions/_shared/public-storage-url.ts';

const internal = 'http://api-gw:8000';
const external = 'https://erp-api.the-breakery.com';
const path = '/storage/v1/object/sign/zreports/test%20receipt.pdf?token=signed_fixture';
test('legacy cloud URL is unchanged when no public endpoint is configured', () => {
  const url = 'https://fixture.supabase.co' + path;
  assert.equal(publicStorageSignedUrl(url, 'https://fixture.supabase.co', undefined), url);
});
test('public endpoint preserves the exact signed path and token', () => {
  assert.equal(publicStorageSignedUrl(internal + path, internal, external), external + path);
  assert.equal(publicStorageSignedUrl(internal + path, internal, 'http://127.0.0.1:28000'), 'http://127.0.0.1:28000' + path);
  assert.equal(publicStorageSignedUrl(external + path, internal, external), external + path);
});
test('rejects invalid public origins, untrusted signed origin and non-signed paths', () => {
  for (const url of ['http://evil.example', 'https://user:pass@erp-api.the-breakery.com', external + '/path', external + '?x=1']) {
    assert.throws(() => publicStorageSignedUrl(internal + path, internal, url));
  }
  assert.throws(() => publicStorageSignedUrl('https://evil.example' + path, internal, external));
  assert.throws(() => publicStorageSignedUrl(internal + '/storage/v1/object/public/zreports/test.pdf', internal, external));
});
