// The extension modules of `lw qa` (audit fixes spec 2.8). An extension is a module named `qa-<x>`
// whose package root exports `qaExtension`, or a module that `qa.extensions` names. `lw qa` loads
// each one from the project folder, so the core imports no file of an extension.
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LaunchwrightError, messageOf, resolveImport } from '../kernel/index.mts';
import { type QaConfig, qaConfigOf } from '../config.mts';
import { type DeviceKind, deviceKindSources, registerDeviceKind } from '../device/services/device-kinds.mts';
import type { QaTarget } from '../drivers/target/contract.mts';
import type { CheckRule } from '../services/check.mts';
import type { ReportRule } from '../services/report.mts';
import type { QaSubcommand } from './qa.command.mts';

/** What an extension module exports as `qaExtension`. */
export interface QaExtension {
  /** The module name, for example `qa-device`. */
  name: string;
  /** The `lw qa <sub>` subcommands of the module, by name. Each loads on first use. */
  subcommands?: Readonly<Record<string, () => Promise<QaSubcommand>>>;
  /** The `qa.target` drivers of the module, built from config section `qa`, the project root and the process env. */
  targets?(config: QaConfig, root: string, env?: Readonly<Record<string, string | undefined>>): Record<string, QaTarget>;
  /** Rules that `lw qa check` runs. Each name is `<prefix>:<rule>`, the prefix being the module name without `qa-`. */
  checks?(): readonly QaCheckRule[];
  /** Rules that `lw qa report check` runs, named as `checks` are. */
  reportChecks?(): readonly QaReportRule[];
  /** Device kinds of the module, by name. The loader registers each one with the module name as its source. */
  deviceKinds?: Readonly<Record<string, DeviceKind>>;
}

/** A rule of `lw qa check` that an extension gives. */
export type QaCheckRule = CheckRule;

/** A rule of `lw qa report check` that an extension gives. */
export type QaReportRule = ReportRule;

/** The prefix of an extension module name. */
export const EXTENSION_PREFIX = 'qa-';

/** The source of the core subcommands in a clash message. */
export const CORE_SOURCE = 'core';

/** The extension modules that the config sections enable: each section named `qa-<x>`, sorted. */
export function extensionNames(sections: Record<string, unknown> = {}): string[] {
  return Object.keys(sections)
    .filter((name) => name.startsWith(EXTENSION_PREFIX))
    .sort();
}

function isExtension(value: unknown): value is QaExtension {
  return typeof value === 'object' && value !== null && typeof (value as { name?: unknown }).name === 'string';
}

/** A name that one source gives: a subcommand, a target, a device kind or a check rule. */
export interface SourcedName {
  readonly name: string;
  readonly source: string;
}

/**
 * Throws `qa.extension.clash` when two sources give one name of `what`. `taken` maps each name that
 * a source already holds to that source. One source may give a name again.
 */
export function assertNoClash(what: string, given: Iterable<SourcedName>, taken: ReadonlyMap<string, string> = new Map()): void {
  const holders = new Map(taken);
  for (const { name, source } of given) {
    const holder = holders.get(name);
    if (holder !== undefined && holder !== source) {
      throw new LaunchwrightError('qa.extension.clash', `${holder} and ${source} both give the ${what} ${name}. Rename it in one of them.`, {
        context: { what, name, sources: [holder, source] },
      });
    }
    holders.set(name, source);
  }
}

/** Each key of `record` of each extension, with the extension name as its source. */
function sourcedKeys(extensions: readonly QaExtension[], record: (e: QaExtension) => object | undefined): SourcedName[] {
  return extensions.flatMap((e) => Object.keys(record(e) ?? {}).map((name) => ({ name, source: e.name })));
}

/** The prefix of the rule names of an extension: its name without `qa-`, then `:`. */
export function rulePrefix(extension: string): string {
  return `${extension.startsWith(EXTENSION_PREFIX) ? extension.slice(EXTENSION_PREFIX.length) : extension}:`;
}

interface NamedRule<C, R> {
  readonly name: string;
  run(ctx: C): R | Promise<R>;
}

/**
 * The rules that `give` takes from each extension. Throws `qa.extension` for a name without the
 * prefix of its extension, and `qa.extension.clash` for a name that two extensions give.
 */
function sourcedRules<T extends NamedRule<never, unknown>>(extensions: readonly QaExtension[], what: string, give: (e: QaExtension) => readonly T[] | undefined): T[] {
  const out: Array<{ rule: T; source: string }> = [];
  for (const e of extensions) {
    const prefix = rulePrefix(e.name);
    for (const rule of give(e) ?? []) {
      if (!rule.name.startsWith(prefix) || rule.name.length === prefix.length) {
        throw new LaunchwrightError('qa.extension', `${e.name} gives the ${what} ${rule.name}, and the name needs the prefix ${prefix}. Rename it to ${prefix}<rule>.`, {
          context: { extension: e.name, rule: rule.name },
        });
      }
      out.push({ rule, source: e.name });
    }
  }
  assertNoClash(what, out.map(({ rule, source }) => ({ name: rule.name, source })));
  return out.map(({ rule }) => rule);
}

/** `rule` with a `run` that fails with `qa.check.rule`, naming the rule, when the rule throws. */
function guarded<C, R>(rule: NamedRule<C, R>): NamedRule<C, R> {
  return {
    name: rule.name,
    async run(ctx: C): Promise<R> {
      try {
        return await rule.run(ctx);
      } catch (cause) {
        throw new LaunchwrightError('qa.check.rule', `The rule ${rule.name} failed: ${messageOf(cause)}. Fix the rule in its extension.`, { cause, context: { rule: rule.name } });
      }
    },
  };
}

/** The `lw qa check` rules of every extension. A rule that throws fails with `qa.check.rule`. */
export function extensionCheckRules(extensions: readonly QaExtension[]): QaCheckRule[] {
  return sourcedRules(extensions, 'check rule', (e) => e.checks?.()).map(guarded);
}

/** The `lw qa report check` rules of every extension. A rule that throws fails with `qa.check.rule`. */
export function extensionReportRules(extensions: readonly QaExtension[]): QaReportRule[] {
  return sourcedRules(extensions, 'report rule', (e) => e.reportChecks?.()).map(guarded);
}

/**
 * Checks the subcommands of `extensions` against the `core` subcommands and each other, their
 * device kinds against the registered ones, and the names of their rules. Then registers the device
 * kinds. Throws `qa.extension.clash`, or `qa.extension` for a rule name without its prefix.
 */
export function installExtensions(extensions: readonly QaExtension[], core: readonly string[]): void {
  assertNoClash('subcommand', sourcedKeys(extensions, (e) => e.subcommands), new Map(core.map((name) => [name, CORE_SOURCE])));
  assertNoClash('device kind', sourcedKeys(extensions, (e) => e.deviceKinds), deviceKindSources());
  extensionCheckRules(extensions);
  extensionReportRules(extensions);
  for (const e of extensions) {
    for (const [name, kind] of Object.entries(e.deviceKinds ?? {})) registerDeviceKind(name, kind, e.name);
  }
}

/** The file of a `qa.extensions` entry: a path under `root` for `./` and `../`, else a package from `node_modules`. */
function entryFile(entry: string, root: string): string {
  if (entry.startsWith('./') || entry.startsWith('../')) {
    const file = resolve(root, entry);
    const rel = relative(root, file);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new LaunchwrightError('qa.extension', `qa.extensions entry ${entry} resolves to ${file}, outside the project root ${root}. Move the file under the root or install it as a package.`, {
        context: { entry },
      });
    }
    return file;
  }
  try {
    return resolveImport(entry, root);
  } catch (cause) {
    throw new LaunchwrightError('qa.extension', `qa.extensions entry ${entry} does not resolve from ${root}. Install the package or fix the entry.`, { cause, context: { entry } });
  }
}

/** `qaExtension` of the module that `entry` of `qa.extensions` names. */
async function loadEntry(entry: string, root: string): Promise<QaExtension> {
  const file = entryFile(entry, root);
  let ns: { qaExtension?: unknown };
  try {
    ns = (await import(pathToFileURL(file).href)) as { qaExtension?: unknown };
  } catch (cause) {
    const loader = /\.[cm]?tsx?$/.test(file) ? ' A TypeScript file loads only when the caller registers a loader such as tsx, as the lw-qa bin and lw do.' : '';
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new LaunchwrightError('qa.extension', `qa.extensions entry ${entry} does not load from ${file}: ${reason}.${loader}`, { cause, context: { entry, file } });
  }
  if (!isExtension(ns.qaExtension)) {
    throw new LaunchwrightError('qa.extension', `${file} exports no qaExtension, so lw qa cannot use qa.extensions entry ${entry}.`, { context: { entry, file } });
  }
  return ns.qaExtension;
}

/**
 * Loads `qaExtension` of each enabled extension module from the project at `root`: the sections
 * named `qa-<x>`, then the entries of `qa.extensions` in list order. A module that does not load
 * or exports no extension fails with `qa.extension`. A section may replace a `builtin` extension of
 * its name. A `qa.extensions` module whose name another loaded extension holds fails with
 * `qa.extension.clash`.
 */
export async function loadExtensions(root: string, sections: Record<string, unknown> = {}, builtin: readonly QaExtension[] = []): Promise<QaExtension[]> {
  const out: QaExtension[] = [];
  const names = new Map(builtin.map((e) => [e.name, e.name]));
  for (const name of extensionNames(sections)) {
    const specifier = `@launchwrighthq/${name}`;
    let ns: { qaExtension?: unknown };
    try {
      ns = (await import(pathToFileURL(resolveImport(specifier, root)).href)) as { qaExtension?: unknown };
    } catch (cause) {
      throw new LaunchwrightError('qa.extension', `The config enables module ${name}, and ${specifier} does not load from ${root}. Install the package or remove section ${name}.`, {
        cause,
        context: { module: name },
      });
    }
    if (!isExtension(ns.qaExtension)) {
      throw new LaunchwrightError('qa.extension', `${specifier} exports no qaExtension, so lw qa cannot use module ${name}.`, { context: { module: name } });
    }
    out.push(ns.qaExtension);
    names.set(ns.qaExtension.name, specifier);
  }
  for (const entry of qaConfigOf(sections).extensions) {
    const extension = await loadEntry(entry, root);
    assertNoClash('extension name', [{ name: extension.name, source: entry }], names);
    names.set(extension.name, entry);
    out.push(extension);
  }
  return out;
}

/** The targets of every extension. A target name that two extensions give fails with `qa.extension.clash`. */
export function extensionTargets(
  extensions: readonly QaExtension[],
  config: QaConfig,
  root: string,
  env?: Readonly<Record<string, string | undefined>>,
): Record<string, QaTarget> {
  const built = extensions.map((e) => ({ name: e.name, targets: e.targets?.(config, root, env) ?? {} }));
  assertNoClash('target', built.flatMap((b) => Object.keys(b.targets).map((name) => ({ name, source: b.name }))));
  return Object.assign({}, ...built.map((b) => b.targets)) as Record<string, QaTarget>;
}
