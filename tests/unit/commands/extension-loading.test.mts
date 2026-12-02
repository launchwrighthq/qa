// `lw qa` with the extensions that `qa.extensions` names: project files and packages of any scope,
// loaded after the extensions that the caller passes.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadExtensions } from '../../../src/commands/extensions.mts';
import { qaCommand } from '../../../src/commands/qa.command.mts';
import { qaExtension as deviceExtension } from '../../../src/device/services/extension.mts';
import { tmpDir } from '../../../src/kernel/testing/index.mts';

/** The device entry of the library, which a project module imports to call `registerDeviceKind`. */
const DEVICE_ENTRY = fileURLToPath(new URL('../../../src/device/index.mts', import.meta.url));

/** The source of an extension module named `name` that adds the subcommand `sub`, which prints its args. */
function helloSource(name: string, sub = 'hello', extra = ''): string {
  return `export const qaExtension = {
  name: '${name}',
  subcommands: { ${sub}: async () => ({ name: '${sub}', summary: 'prints its args', run: async (args, opts) => (opts.out(['${sub}', ...args].join(' ')), 0) }) },
  ${extra}
};
`;
}

/** A project root that holds `files`, each at its path relative to the root. */
async function project(files: Record<string, string>): Promise<string> {
  const root = await tmpDir();
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

function io(cwd: string, config: Record<string, unknown>) {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, opts: { cwd, out: (l: string) => out.push(l), err: (l: string) => err.push(l), config, extensions: [deviceExtension] } };
}

describe('loadExtensions of qa.extensions', () => {
  it('loads a package of any scope from the project node_modules', async () => {
    const root = await project({
      'node_modules/@acme/qa-tools/package.json': JSON.stringify({ name: '@acme/qa-tools', type: 'module', exports: { '.': './index.mjs' } }),
      'node_modules/@acme/qa-tools/index.mjs': helloSource('qa-tools'),
    });
    const [ext] = await loadExtensions(root, { qa: { extensions: ['@acme/qa-tools'] } });
    expect(ext?.name).toBe('qa-tools');
  });

  it('refuses a relative entry that resolves outside the project root', async () => {
    const root = await project({});
    await expect(loadExtensions(root, { qa: { extensions: ['../outside.mts'] } })).rejects.toMatchObject({ code: 'qa.extension', message: expect.stringContaining('outside the project root') });
  });

  it('fails with qa.extension and the file name when the file does not load', async () => {
    const root = await project({});
    await expect(loadExtensions(root, { qa: { extensions: ['./qa/missing.mts'] } })).rejects.toMatchObject({
      code: 'qa.extension',
      message: expect.stringContaining(join(root, 'qa', 'missing.mts')),
    });
  });

  it('fails with qa.extension when a package entry is not installed', async () => {
    await expect(loadExtensions(await project({}), { qa: { extensions: ['@acme/qa-absent'] } })).rejects.toMatchObject({
      code: 'qa.extension',
      message: expect.stringContaining('@acme/qa-absent'),
    });
  });

  it('fails with qa.extension when a project file exports no qaExtension', async () => {
    const root = await project({ 'qa/extensions/bare.mts': 'export const other = 1;\n' });
    await expect(loadExtensions(root, { qa: { extensions: ['./qa/extensions/bare.mts'] } })).rejects.toMatchObject({
      code: 'qa.extension',
      message: expect.stringContaining('exports no qaExtension'),
    });
  });
});

describe('lw qa with qa.extensions', () => {
  it('runs the subcommand of a project file that qa.extensions names', async () => {
    const root = await project({ 'qa/extensions/hello.mts': helloSource('qa-hello') });
    const c = io(root, { qa: { extensions: ['./qa/extensions/hello.mts'] } });
    expect(await qaCommand.run(['hello', 'world'], c.opts)).toBe(0);
    expect(c.out).toEqual(['hello world']);
  });

  it('lists a device whose kind a project extension declares or registers', async () => {
    const extra = `deviceKinds: { 'hello-phone': { access: 'adb', target: 'android-adb' } },`;
    const module = `import { registerDeviceKind } from ${JSON.stringify(DEVICE_ENTRY)};\nregisterDeviceKind('hello-tv', { access: 'adb', target: 'android-adb' });\n${helloSource('qa-kinds', 'kinds', extra)}`;
    const root = await project({ 'qa/extensions/kinds.mts': module });
    const devices = { phone: { rig: 'local', kind: 'hello-phone' }, tv: { rig: 'local', kind: 'hello-tv' } };
    const c = io(root, { qa: { extensions: ['./qa/extensions/kinds.mts'], device: { devices } } });
    expect(await qaCommand.run(['device', 'list'], c.opts)).toBe(0);
    expect(c.out.filter((l) => l.startsWith('device'))).toEqual([`device ${'phone'.padEnd(16)} ${'hello-phone'.padEnd(17)} rig local`, `device ${'tv'.padEnd(16)} ${'hello-tv'.padEnd(17)} rig local`]);
  });

  it('refuses a project extension that declares the built-in kind android', async () => {
    const extra = `deviceKinds: { android: { access: 'adb', target: 'android-adb' } },`;
    const root = await project({ 'qa/extensions/own-android.mts': helloSource('qa-own-android', 'own', extra) });
    const c = io(root, { qa: { extensions: ['./qa/extensions/own-android.mts'] } });
    await expect(qaCommand.run(['own'], c.opts)).rejects.toMatchObject({
      code: 'qa.extension.clash',
      message: 'qa-device and qa-own-android both give the device kind android. Rename it in one of them.',
    });
  });

  it('refuses two qa.extensions modules with one extension name, naming the name and both entries', async () => {
    const root = await project({ 'qa/extensions/a.mts': helloSource('qa-hello', 'greet'), 'qa/extensions/b.mts': helloSource('qa-hello', 'wave') });
    const c = io(root, { qa: { extensions: ['./qa/extensions/a.mts', './qa/extensions/b.mts'] } });
    await expect(qaCommand.run(['greet'], c.opts)).rejects.toMatchObject({
      code: 'qa.extension.clash',
      message: './qa/extensions/a.mts and ./qa/extensions/b.mts both give the extension name qa-hello. Rename it in one of them.',
    });
  });

  it('refuses a qa.extensions module named after the built-in device extension', async () => {
    const root = await project({ 'qa/extensions/device.mts': helloSource('qa-device', 'own') });
    const c = io(root, { qa: { extensions: ['./qa/extensions/device.mts'] } });
    await expect(qaCommand.run(['own'], c.opts)).rejects.toMatchObject({
      code: 'qa.extension.clash',
      message: 'qa-device and ./qa/extensions/device.mts both give the extension name qa-device. Rename it in one of them.',
    });
  });

  it('refuses two project extensions that give one subcommand', async () => {
    const root = await project({ 'qa/extensions/a.mts': helloSource('qa-a'), 'qa/extensions/b.mts': helloSource('qa-b') });
    const c = io(root, { qa: { extensions: ['./qa/extensions/a.mts', './qa/extensions/b.mts'] } });
    await expect(qaCommand.run(['hello'], c.opts)).rejects.toMatchObject({
      code: 'qa.extension.clash',
      message: 'qa-a and qa-b both give the subcommand hello. Rename it in one of them.',
    });
  });
});
