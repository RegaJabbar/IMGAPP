import test from 'node:test';
import assert from 'node:assert/strict';
import {translations} from './translations';

function collectLeaves(obj: unknown, prefix = ''): string[] {
  if (typeof obj === 'string') {
    assert.ok(obj.trim().length > 0, `Empty translation string at ${prefix}`);
    return [prefix];
  }
  if (obj && typeof obj === 'object') {
    return Object.entries(obj).flatMap(([k, v]) =>
      collectLeaves(v, prefix ? `${prefix}.${k}` : k)
    );
  }
  return [];
}

test('English and Kurdish translations share identical keys with non-empty values', () => {
  const enKeys = collectLeaves(translations.en).sort();
  const kuKeys = collectLeaves(translations.ku).sort();
  assert.deepEqual(kuKeys, enKeys);
  assert.equal(translations.en.appName, 'IMGW');
  assert.equal(translations.ku.appName, 'IMGW');
  assert.match(translations.en.versionLabel, /1\.0\.0/);
  assert.match(translations.ku.versionLabel, /1\.0\.0/);
});
