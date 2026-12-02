import { tmpDir } from '../../../src/kernel/testing/index.mts';
import { describe, expect, it } from 'vitest';
import { assertNoClash, extensionNames, extensionTargets, installExtensions, loadExtensions, type QaExtension } from '../../../src/commands/extensions.mts';
import { qaConfig } from '../../../src/config.mts';
import { deviceKind, deviceKindSources } from '../../../src/device/services/device-kinds.mts';
import type { QaTarget } from '../../../src/drivers/target/contract.mts';
import { extensionProject } from '../../support/extension-package.mts';

describe('extensionNames', () => {
  it('names each config section that starts with qa- in sorted order', () => {
    expect(extensionNames({ qa: {}, 'qa-intake': {}, db: {}, 'qa-device': {} })).toEqual(['qa-device', 'qa-intake']);
  });
});

describe('loadExtensions', () => {
  it('loads qaExtension of each enabled module from the project folder', async () => {
    const root = await extensionProject();
    const [ext] = await loadExtensions(root, { 'qa-probe': {} });
    expect(ext?.name).toBe('qa-probe');
    expect(Object.keys(ext?.subcommands ?? {})).toEqual(['probe']);
  });

  it('lets a config section package replace the built-in extension of its name', async () => {
    const root = await extensionProject();
    const loaded = await loadExtensions(root, { 'qa-probe': {} }, [{ name: 'qa-probe' }]);
    expect(Object.keys(loaded[0]?.subcommands ?? {})).toEqual(['probe']);
  });

  it('loads nothing when no config section names an extension', async () => {
    expect(await loadExtensions(await tmpDir(), { qa: {} })).toEqual([]);
  });

  it('fails with qa.extension and the module name when the package is not installed', async () => {
    await expect(loadExtensions(await tmpDir(), { 'qa-probe': {} })).rejects.toMatchObject({ code: 'qa.extension', message: expect.stringContaining('@launchwrighthq/qa-probe') });
  });

  it('fails with qa.extension when the package exports no qaExtension', async () => {
    const root = await extensionProject({ bare: true });
    await expect(loadExtensions(root, { 'qa-probe': {} })).rejects.toMatchObject({ code: 'qa.extension', message: expect.stringContaining('exports no qaExtension') });
  });
});

describe('extensionTargets', () => {
  it('builds the targets of each extension from the qa config and the project root', async () => {
    const root = await extensionProject();
    const targets = extensionTargets(await loadExtensions(root, { 'qa-probe': {} }), qaConfig.parse({ reportDir: 'r' }), root);
    expect(targets).toEqual({ 'probe-phone': { name: 'probe-phone', reportDir: 'r', root } });
  });

  it('refuses a target name that two extensions give', () => {
    const withPhone = (name: string): QaExtension => ({ name, targets: () => ({ phone: {} as QaTarget }) });
    expect(() => extensionTargets([withPhone('qa-a'), withPhone('qa-b')], qaConfig.parse({}), '/root')).toThrow(
      expect.objectContaining({ code: 'qa.extension.clash', message: 'qa-a and qa-b both give the target phone. Rename it in one of them.' }),
    );
  });
});

describe('assertNoClash', () => {
  it('names the name and both sources when two sources give one name', () => {
    const given = [
      { name: 'hello', source: 'qa-a' },
      { name: 'hello', source: 'qa-b' },
    ];
    expect(() => assertNoClash('subcommand', given)).toThrow(expect.objectContaining({ code: 'qa.extension.clash', message: 'qa-a and qa-b both give the subcommand hello. Rename it in one of them.' }));
  });

  it('accepts a name that the holding source gives again', () => {
    expect(() => assertNoClash('device kind', [{ name: 'tv', source: 'qa-a' }], new Map([['tv', 'qa-a']]))).not.toThrow();
  });
});

describe('installExtensions', () => {
  it('refuses an extension subcommand that a core subcommand holds', () => {
    const ext: QaExtension = { name: 'qa-own-check', subcommands: { check: async () => ({ name: 'check', summary: 'a second check', run: async () => 0 }) } };
    expect(() => installExtensions([ext], ['check'])).toThrow(expect.objectContaining({ code: 'qa.extension.clash', message: 'core and qa-own-check both give the subcommand check. Rename it in one of them.' }));
  });

  it('registers the device kinds of an extension with the extension as source', () => {
    installExtensions([{ name: 'qa-kinds', deviceKinds: { 'kinds-phone': { access: 'adb', target: 'android-adb' } } }], []);
    expect(deviceKind('kinds-phone')).toEqual({ access: 'adb', target: 'android-adb' });
    expect(deviceKindSources().get('kinds-phone')).toBe('qa-kinds');
  });

  it('refuses a device kind that an earlier extension declares', () => {
    const kinds = { 'shared-phone': { access: 'adb', target: 'android-adb' } } as const;
    expect(() => installExtensions([{ name: 'qa-first', deviceKinds: kinds }, { name: 'qa-second', deviceKinds: kinds }], [])).toThrow(
      expect.objectContaining({ code: 'qa.extension.clash', message: 'qa-first and qa-second both give the device kind shared-phone. Rename it in one of them.' }),
    );
  });
});
