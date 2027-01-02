import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { COLLEGES } from '../src/lib/data';
import { SUPPORTED_COLLEGES } from '../scripts/config';

describe('college registry sync', () => {
  it('matches IDs exactly between scripts/config.ts and src/lib/data.ts', () => {
    const appIds = COLLEGES.map((c) => c.id);
    const scraperIds = SUPPORTED_COLLEGES.map((c) => c.id);

    assert.equal(new Set(appIds).size, appIds.length, 'Duplicate IDs in src/lib/data.ts');
    assert.equal(new Set(scraperIds).size, scraperIds.length, 'Duplicate IDs in scripts/config.ts');

    const sortedApp = [...appIds].sort();
    const sortedScraper = [...scraperIds].sort();
    assert.deepEqual(sortedApp, sortedScraper);
    assert.equal(COLLEGES.length, 41);
  });

  it('includes non-empty name and city for every college', () => {
    for (const c of COLLEGES) {
      assert.ok(c.id.trim().length > 0, `Empty id in COLLEGES`);
      assert.ok(c.name.trim().length > 0, `Empty name for ${c.id}`);
      assert.ok(c.city.trim().length > 0, `Empty city for ${c.id}`);
    }
  });
});
