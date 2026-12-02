import {
  qaConfigOf
} from "./chunk-DMQDIH5J.js";
import {
  resolveImport
} from "./chunk-5AJ7M7K5.js";
import {
  LaunchwrightError,
  messageOf
} from "./chunk-KK6DCU3O.js";

// src/device/services/device-kinds.mts
var kinds = /* @__PURE__ */ new Map();
var sources = /* @__PURE__ */ new Map();
var BUILT_IN = "qa-device";
function registerDeviceKind(name, kind, source) {
  kinds.set(name, Object.freeze({ ...kind }));
  if (source !== void 0) sources.set(name, source);
}
function deviceKindSources() {
  return new Map(sources);
}
function deviceKindNames() {
  return [...kinds.keys()].sort();
}
function deviceKind(kind) {
  const found = kinds.get(kind);
  if (found === void 0) {
    throw new LaunchwrightError("qa.device.kind", `No device kind ${kind}. Kinds: ${deviceKindNames().join(", ")}. registerDeviceKind adds one.`, { context: { kind } });
  }
  return found;
}
registerDeviceKind("android", { access: "adb", target: "android-adb" }, BUILT_IN);
registerDeviceKind("android-emulator", { access: "adb", target: "android-emulator", emulator: true }, BUILT_IN);
registerDeviceKind("ios", { access: "webkit", target: "ios-webkit" }, BUILT_IN);
registerDeviceKind("ios-simulator", { access: "webkit", target: "ios-simulator", simulator: true }, BUILT_IN);
registerDeviceKind("ios-safari", { access: "webdriver", target: "browserstack", browser: "safari" }, BUILT_IN);
registerDeviceKind("android-chrome", { access: "webdriver", target: "browserstack", browser: "chrome", console: true }, BUILT_IN);

// src/commands/extensions.mts
import { isAbsolute, relative, resolve, sep } from "path";
import { pathToFileURL } from "url";
var EXTENSION_PREFIX = "qa-";
var CORE_SOURCE = "core";
function extensionNames(sections = {}) {
  return Object.keys(sections).filter((name) => name.startsWith(EXTENSION_PREFIX)).sort();
}
function isExtension(value) {
  return typeof value === "object" && value !== null && typeof value.name === "string";
}
function assertNoClash(what, given, taken = /* @__PURE__ */ new Map()) {
  const holders = new Map(taken);
  for (const { name, source } of given) {
    const holder = holders.get(name);
    if (holder !== void 0 && holder !== source) {
      throw new LaunchwrightError("qa.extension.clash", `${holder} and ${source} both give the ${what} ${name}. Rename it in one of them.`, {
        context: { what, name, sources: [holder, source] }
      });
    }
    holders.set(name, source);
  }
}
function sourcedKeys(extensions, record) {
  return extensions.flatMap((e) => Object.keys(record(e) ?? {}).map((name) => ({ name, source: e.name })));
}
function rulePrefix(extension) {
  return `${extension.startsWith(EXTENSION_PREFIX) ? extension.slice(EXTENSION_PREFIX.length) : extension}:`;
}
function sourcedRules(extensions, what, give) {
  const out = [];
  for (const e of extensions) {
    const prefix = rulePrefix(e.name);
    for (const rule of give(e) ?? []) {
      if (!rule.name.startsWith(prefix) || rule.name.length === prefix.length) {
        throw new LaunchwrightError("qa.extension", `${e.name} gives the ${what} ${rule.name}, and the name needs the prefix ${prefix}. Rename it to ${prefix}<rule>.`, {
          context: { extension: e.name, rule: rule.name }
        });
      }
      out.push({ rule, source: e.name });
    }
  }
  assertNoClash(what, out.map(({ rule, source }) => ({ name: rule.name, source })));
  return out.map(({ rule }) => rule);
}
function guarded(rule) {
  return {
    name: rule.name,
    async run(ctx) {
      try {
        return await rule.run(ctx);
      } catch (cause) {
        throw new LaunchwrightError("qa.check.rule", `The rule ${rule.name} failed: ${messageOf(cause)}. Fix the rule in its extension.`, { cause, context: { rule: rule.name } });
      }
    }
  };
}
function extensionCheckRules(extensions) {
  return sourcedRules(extensions, "check rule", (e) => e.checks?.()).map(guarded);
}
function extensionReportRules(extensions) {
  return sourcedRules(extensions, "report rule", (e) => e.reportChecks?.()).map(guarded);
}
function installExtensions(extensions, core) {
  assertNoClash("subcommand", sourcedKeys(extensions, (e) => e.subcommands), new Map(core.map((name) => [name, CORE_SOURCE])));
  assertNoClash("device kind", sourcedKeys(extensions, (e) => e.deviceKinds), deviceKindSources());
  extensionCheckRules(extensions);
  extensionReportRules(extensions);
  for (const e of extensions) {
    for (const [name, kind] of Object.entries(e.deviceKinds ?? {})) registerDeviceKind(name, kind, e.name);
  }
}
function entryFile(entry, root) {
  if (entry.startsWith("./") || entry.startsWith("../")) {
    const file = resolve(root, entry);
    const rel = relative(root, file);
    if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new LaunchwrightError("qa.extension", `qa.extensions entry ${entry} resolves to ${file}, outside the project root ${root}. Move the file under the root or install it as a package.`, {
        context: { entry }
      });
    }
    return file;
  }
  try {
    return resolveImport(entry, root);
  } catch (cause) {
    throw new LaunchwrightError("qa.extension", `qa.extensions entry ${entry} does not resolve from ${root}. Install the package or fix the entry.`, { cause, context: { entry } });
  }
}
async function loadEntry(entry, root) {
  const file = entryFile(entry, root);
  let ns;
  try {
    ns = await import(pathToFileURL(file).href);
  } catch (cause) {
    const loader = /\.[cm]?tsx?$/.test(file) ? " A TypeScript file loads only when the caller registers a loader such as tsx, as the lw-qa bin and lw do." : "";
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new LaunchwrightError("qa.extension", `qa.extensions entry ${entry} does not load from ${file}: ${reason}.${loader}`, { cause, context: { entry, file } });
  }
  if (!isExtension(ns.qaExtension)) {
    throw new LaunchwrightError("qa.extension", `${file} exports no qaExtension, so lw qa cannot use qa.extensions entry ${entry}.`, { context: { entry, file } });
  }
  return ns.qaExtension;
}
async function loadExtensions(root, sections = {}, builtin = []) {
  const out = [];
  const names = new Map(builtin.map((e) => [e.name, e.name]));
  for (const name of extensionNames(sections)) {
    const specifier = `@launchwrighthq/${name}`;
    let ns;
    try {
      ns = await import(pathToFileURL(resolveImport(specifier, root)).href);
    } catch (cause) {
      throw new LaunchwrightError("qa.extension", `The config enables module ${name}, and ${specifier} does not load from ${root}. Install the package or remove section ${name}.`, {
        cause,
        context: { module: name }
      });
    }
    if (!isExtension(ns.qaExtension)) {
      throw new LaunchwrightError("qa.extension", `${specifier} exports no qaExtension, so lw qa cannot use module ${name}.`, { context: { module: name } });
    }
    out.push(ns.qaExtension);
    names.set(ns.qaExtension.name, specifier);
  }
  for (const entry of qaConfigOf(sections).extensions) {
    const extension = await loadEntry(entry, root);
    assertNoClash("extension name", [{ name: extension.name, source: entry }], names);
    names.set(extension.name, entry);
    out.push(extension);
  }
  return out;
}
function extensionTargets(extensions, config, root, env) {
  const built = extensions.map((e) => ({ name: e.name, targets: e.targets?.(config, root, env) ?? {} }));
  assertNoClash("target", built.flatMap((b) => Object.keys(b.targets).map((name) => ({ name, source: b.name }))));
  return Object.assign({}, ...built.map((b) => b.targets));
}

export {
  registerDeviceKind,
  deviceKindSources,
  deviceKindNames,
  deviceKind,
  EXTENSION_PREFIX,
  extensionNames,
  extensionCheckRules,
  extensionReportRules,
  installExtensions,
  loadExtensions,
  extensionTargets
};
//# sourceMappingURL=chunk-3LQSTEGZ.js.map