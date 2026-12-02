// The compiled `lw-qa` bin with a project extension: a `.mts` file that `qa.toml` names and that
// imports `@launchwrighthq/qa/device` writes the device kind registry that the bin reads.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { tmpDir } from '../../../src/kernel/testing/index.mts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const BIN = join(ROOT, 'bin/lw-qa.mjs');
/** The launcher runs this file. `pnpm compile` writes it, and the test needs it. */
const COMPILED = join(ROOT, 'dist/bin/lw-qa.js');

const TV_EXTENSION = `import { registerDeviceKind } from '@launchwrighthq/qa/device';

registerDeviceKind('tv-box', { access: 'adb', target: 'android-adb' });

export const qaExtension = {
  name: 'qa-tv',
  subcommands: { tv: async () => ({ name: 'tv', summary: 'prints its args', run: async (args, opts) => (opts.out(['tv', ...args].join(' ')), 0) }) },
};
`;

const QA_TOML = `extensions = ["./qa/extensions/tv.mts"]

[device.devices.lounge]
rig = "local"
kind = "tv-box"
`;

let project: string;

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runBin(args: string[]): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd: project, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

describe.skipIf(!existsSync(COMPILED))('lw-qa bin with a project extension (needs dist/bin/lw-qa.js from pnpm compile)', () => {
  beforeAll(async () => {
    project = await tmpDir();
    await mkdir(join(project, 'node_modules/@launchwrighthq'), { recursive: true });
    await symlink(ROOT, join(project, 'node_modules/@launchwrighthq/qa'), 'dir');
    await mkdir(join(project, 'qa/extensions'), { recursive: true });
    await writeFile(join(project, 'qa/extensions/tv.mts'), TV_EXTENSION);
    await writeFile(join(project, 'qa.toml'), QA_TOML);
  });

  it('runs the subcommand of the extension file', async () => {
    const run = await runBin(['tv', 'on']);
    expect(run.stderr).toBe('');
    expect(run.code).toBe(0);
    expect(run.stdout).toBe('tv on\n');
  });

  it('lists a device of the kind that the extension file registers through @launchwrighthq/qa/device', async () => {
    const run = await runBin(['device', 'list']);
    expect(run.code).toBe(0);
    expect(run.stdout.split('\n')).toContain(`device ${'lounge'.padEnd(16)} ${'tv-box'.padEnd(17)} rig local`);
  });
});
