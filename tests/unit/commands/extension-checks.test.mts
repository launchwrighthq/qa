import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpDir } from '../../../src/kernel/testing/index.mts';
import { describe, expect, it } from 'vitest';
import { extensionCheckRules, extensionReportRules, installExtensions, type QaExtension, rulePrefix } from '../../../src/commands/extensions.mts';
import { qaCommand, SUBCOMMANDS } from '../../../src/commands/qa.command.mts';
import { writeReportFixture } from '../../../src/testing/report-fixture.mts';

async function project(files: Record<string, string>): Promise<string> {
  const root = await tmpDir();
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), text);
  }
  return root;
}

/** The project file of an extension with one check rule and one report rule. */
const RULES_FILE = 'qa/extensions/rules.mts';

const RULES_SOURCE = String.raw`import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const qaExtension = {
  name: 'device',
  checks: () => [
    {
      name: 'device:no-raw-adb',
      async run(ctx) {
        const lines = (await readFile(join(ctx.root, 'qa/flows.mts'), 'utf8')).split('\n');
        const at = lines.findIndex((l) => /\badb shell\b/.test(l));
        return at >= 0 ? [{ file: 'qa/flows.mts', line: at + 1, message: 'runs adb shell directly. Use a device verb.' }] : [];
      },
    },
  ],
  reportChecks: () => [
    {
      name: 'device:unverified',
      run: (ctx) => ((ctx.sections.get(4) ?? '').includes('UNVERIFIED') ? [{ message: 'section 4 holds an UNVERIFIED finding' }] : []),
    },
  ],
};
`;

/** Runs `lw qa` in `root`. The rule extension reaches it only through config `qa.extensions`. */
async function lw(args: string[], root: string): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const config = { qa: { extensions: [`./${RULES_FILE}`] } };
  const code = await qaCommand.run(args, { cwd: root, out: (l) => out.push(l), err: (l) => err.push(l), config });
  return { code, out, err };
}

/** Runs `lw qa check` in `root` with `extensions` in the options. */
function check(root: string, extensions: readonly QaExtension[]): Promise<number> {
  return qaCommand.run(['check'], { cwd: root, out: () => undefined, err: () => undefined, config: {}, extensions });
}

const CLEAN = {
  'apps/api/src/routes.mts': "export default routes((r) => r.group({ name: 'public' }, (g) => { g.page('/', 'home'); }));",
  'apps/client/src/pages/home.page.tsx': 'export default function Home() { return null; }',
  'qa/flows.mts': 'export const flows = [];\n',
  [RULES_FILE]: RULES_SOURCE,
};

describe('extension check rules in lw qa check', () => {
  it('Check rule: a planted file fails lw qa check with the extension rule name', async () => {
    const root = await project(CLEAN);
    expect((await lw(['check'], root)).code).toBe(0);
    await writeFile(join(root, 'qa/flows.mts'), "export const flows = [];\nexec('adb shell input tap 1 2');\n");
    const { code, out, err } = await lw(['check'], root);
    expect(code).toBe(1);
    expect(out).toEqual(['device:no-raw-adb qa/flows.mts:2 runs adb shell directly. Use a device verb.']);
    expect(err).toEqual(['lw qa check: 1 finding(s)']);
  });
});

describe('extension report rules in lw qa report check', () => {
  it('Report rule: a planted report fails lw qa report check with the extension rule name', async () => {
    const root = await project({ [RULES_FILE]: RULES_SOURCE });
    const { mdPath, slug } = await writeReportFixture(join(root, 'docs/qa'));
    const md = `docs/qa/${slug}.md`;
    expect((await lw(['report', 'check', md], root)).code).toBe(0);
    await writeFile(mdPath, (await readFile(mdPath, 'utf8')).replace('## 4 Findings\n', '## 4 Findings\n\n- UNVERIFIED the store page may stall.\n'));
    const { code, err } = await lw(['report', 'check', md], root);
    expect(code).toBe(1);
    expect(err).toEqual([`lw qa report check: ${md} has 1 problem`, '  device:unverified: section 4 holds an UNVERIFIED finding']);
  });
});

describe('rule names of an extension', () => {
  const withCheck = (name: string, rule: string): QaExtension => ({ name, checks: () => [{ name: rule, run: () => [] }] });
  const withReportCheck = (name: string, rule: string): QaExtension => ({ name, reportChecks: () => [{ name: rule, run: () => [] }] });

  it('take the extension name without qa- as their prefix', () => {
    expect(rulePrefix('qa-device')).toBe('device:');
    expect(rulePrefix('device')).toBe('device:');
  });

  it('accept a rule of qa-device named device:<rule>', () => {
    expect(extensionCheckRules([withCheck('qa-device', 'device:no-raw-adb')]).map((r) => r.name)).toEqual(['device:no-raw-adb']);
  });

  it('refuse a check rule or a report rule without the prefix of its extension, with qa.extension', () => {
    expect(() => extensionCheckRules([withCheck('qa-device', 'no-raw-adb')])).toThrow(
      expect.objectContaining({ code: 'qa.extension', message: expect.stringContaining('qa-device gives the check rule no-raw-adb, and the name needs the prefix device:') }),
    );
    expect(() => extensionReportRules([withReportCheck('qa-device', 'device:')])).toThrow(expect.objectContaining({ code: 'qa.extension' }));
  });

  it('refuse a check rule name that two extensions give, naming both', () => {
    expect(() => extensionCheckRules([withCheck('qa-device', 'device:adb'), withCheck('device', 'device:adb')])).toThrow(
      expect.objectContaining({ code: 'qa.extension.clash', message: 'qa-device and device both give the check rule device:adb. Rename it in one of them.' }),
    );
  });

  it('refuse a report rule name that two extensions give when the extensions install', () => {
    expect(() => installExtensions([withReportCheck('qa-device', 'device:perf'), withReportCheck('device', 'device:perf')], SUBCOMMANDS)).toThrow(
      expect.objectContaining({ code: 'qa.extension.clash', message: 'qa-device and device both give the report rule device:perf. Rename it in one of them.' }),
    );
  });

  it('fail the lw qa run with qa.extension.clash before any subcommand runs', async () => {
    const root = await project(CLEAN);
    await expect(check(root, [withCheck('qa-device', 'device:adb'), withCheck('device', 'device:adb')])).rejects.toMatchObject({ code: 'qa.extension.clash' });
  });
});

describe('a rule that throws', () => {
  it('fails with qa.check.rule, names the rule and keeps the cause', async () => {
    const boom = new Error('boom');
    const [rule] = extensionCheckRules([{ name: 'qa-device', checks: () => [{ name: 'device:broken', run: () => Promise.reject(boom) }] }]);
    await expect(Promise.resolve(rule?.run({} as never))).rejects.toMatchObject({ code: 'qa.check.rule', message: expect.stringContaining('device:broken'), cause: boom });
  });
});
