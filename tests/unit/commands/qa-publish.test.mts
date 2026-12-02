import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpDir } from '../../../src/kernel/testing/index.mts';
import { describe, expect, it, vi } from 'vitest';
import publish, { publishManifest } from '../../../src/commands/qa-publish.mts';
import type { QaExtension } from '../../../src/commands/extensions.mts';
import { writeReportFixture } from '../../../src/testing/report-fixture.mts';
import { FakeStorageDriver } from '../../support/fake-storage.mts';

// The storage module is an optional peer that the library does not install. The app of a test gives the disk.
vi.mock('../../../src/services/peers.mts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadStorage: async () => ({ STORAGE: 'storage' }),
}));

function cli(cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  // The gate runs before the command reads the app, so an empty app object is enough for a refusal.
  return { out, err, opts: { cwd, out: (l: string) => out.push(l), err: (l: string) => err.push(l), config: { qa: { publish: { storage: 'QA Reports' } } }, app: {} } };
}

describe('lw qa publish run contract (spec 2.6, R6)', () => {
  it('lists one outward item per storage disk', () => {
    expect(publishManifest('QA Reports').items).toEqual([
      { id: 'outward:storage-publish-qa-reports', group: 'outward', title: 'Copy QA reports and their evidence to the storage disk QA Reports', outward: true },
    ]);
  });

  it('refuses without a grant, prints the manifest and exits 2', async () => {
    const c = cli(await tmpDir());
    expect(await publish.run(['2026-11-23-smoke'], c.opts)).toBe(2);
    expect(c.out[0]).toBe('run contract for "lw qa publish": 1 item(s) need consent');
    expect(c.err.some((l) => l.includes('outward outward:storage-publish-qa-reports'))).toBe(true);
  });

  it('refuses an --allow id for another disk', async () => {
    const c = cli(await tmpDir());
    expect(await publish.run(['2026-11-23-smoke', '--allow', 'outward:storage-publish-other'], c.opts)).toBe(2);
    expect(c.err[0]).toContain('names no item of this manifest');
  });
});

describe('lw qa publish with extension report rules', () => {
  const unverified: QaExtension = {
    name: 'device',
    reportChecks: () => [{ name: 'device:unverified', run: (ctx) => ((ctx.sections.get(4) ?? '').includes('UNVERIFIED') ? [{ message: 'section 4 holds an UNVERIFIED finding' }] : []) }],
  };

  it('refuses a report that fails an extension report rule, and uploads nothing', async () => {
    const root = await tmpDir();
    const { mdPath, slug } = await writeReportFixture(join(root, 'docs/qa'));
    await writeFile(mdPath, (await readFile(mdPath, 'utf8')).replace('## 4 Findings\n', '## 4 Findings\n\n- UNVERIFIED the store page may stall.\n'));
    const driver = new FakeStorageDriver();
    const c = cli(root);
    const opts = { ...c.opts, app: { get: () => ({ driver: () => driver }) }, extensions: [unverified] };
    expect(await publish.run([slug, '--allow-all'], opts)).toBe(1);
    expect(c.err.at(-1)).toContain('qa.publish.check');
    expect(c.err.at(-1)).toContain('section 4 holds an UNVERIFIED finding');
    expect(driver.objects.size).toBe(0);
  });
});
