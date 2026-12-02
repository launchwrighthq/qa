import {
  QA_TARGETS
} from "./chunk-6MUZHHCR.js";
import {
  extensionTargets,
  installExtensions,
  loadExtensions
} from "./chunk-3LQSTEGZ.js";
import {
  createTargetRegistry
} from "./chunk-BTJG7GLD.js";
import {
  ShiftClock
} from "./chunk-ZYIHPZ3V.js";
import {
  qaConfig,
  qaConfigOf
} from "./chunk-DMQDIH5J.js";
import {
  CLOCK,
  CONFIG,
  provider
} from "./chunk-5AJ7M7K5.js";
import {
  BootError
} from "./chunk-KK6DCU3O.js";

// src/commands/qa.command.mts
var SUBCOMMANDS = [
  "changes",
  "session",
  "sweep",
  "report",
  "publish",
  "gc",
  "check",
  "world",
  "fixture",
  "worktree",
  "job",
  "states",
  "paths",
  "telegram",
  "sink",
  "comments",
  "consent"
];
var CORE = {
  changes: () => import("./qa-changes-S2YS3NQS.js"),
  session: () => import("./qa-session-2SRTDVNO.js"),
  sweep: () => import("./qa-sweep-PXNJF5MK.js"),
  report: () => import("./qa-report-QRG46E5B.js"),
  publish: () => import("./qa-publish-Z6GZNCLE.js"),
  gc: () => import("./qa-gc-UL6M6XPE.js"),
  check: () => import("./qa-check-GGM373FK.js"),
  world: () => import("./qa-world-3KQ3HLID.js"),
  fixture: () => import("./qa-fixture-UBTRMWSR.js"),
  worktree: () => import("./qa-worktree-NW4FDWHR.js"),
  job: () => import("./qa-job-WEMKTMZH.js"),
  states: () => import("./qa-states-FUX3OMCH.js"),
  paths: () => import("./qa-paths-MP2YIQ77.js"),
  telegram: () => import("./qa-telegram-L3FOTR2J.js"),
  sink: () => import("./qa-sink-S5US6FZR.js"),
  comments: () => import("./qa-comments-N2XRKM3X.js"),
  consent: () => import("./qa-consent-NCUOVSBD.js")
};
function isCore(sub) {
  return Object.hasOwn(CORE, sub);
}
async function load(sub) {
  return (await CORE[sub]()).default;
}
async function subcommandOf(sub, extensions) {
  if (isCore(sub)) return load(sub);
  const loader = extensions.find((e) => e.subcommands?.[sub])?.subcommands?.[sub];
  return loader ? loader() : void 0;
}
async function usage(opts, extensions) {
  opts.err("usage: lw qa <subcommand> [args]");
  for (const sub of SUBCOMMANDS) opts.err(`  ${sub.padEnd(10)} ${(await load(sub)).summary}`);
  for (const ext of extensions) {
    for (const [sub, loader] of Object.entries(ext.subcommands ?? {})) opts.err(`  ${sub.padEnd(10)} ${(await loader()).summary} (module ${ext.name})`);
  }
  return 2;
}
var DEFAULT_NAME = "lw qa";
function named(opts) {
  const name = opts.commandName ?? DEFAULT_NAME;
  if (name === DEFAULT_NAME) return opts;
  const rename = (write) => (line) => write(line.replace(/\blw qa\b/g, name));
  return { ...opts, out: rename(opts.out), err: rename(opts.err) };
}
var qaCommand = {
  name: "qa",
  summary: "QA passes with evidence, personas, state triggers, devices, fake Telegram, issue intake",
  async run(args, given) {
    const opts = named(given);
    const [first, ...rest] = args;
    const loaded = await loadExtensions(opts.cwd, opts.config, opts.extensions);
    const extensions = [...(opts.extensions ?? []).filter((e) => !loaded.some((l) => l.name === e.name)), ...loaded];
    installExtensions(extensions, SUBCOMMANDS);
    if (first === void 0 || first === "--help" || first === "-h") return usage(opts, extensions);
    const spec = await subcommandOf(first, extensions);
    if (spec === void 0) {
      opts.err(`lw qa: unknown subcommand ${first}. A subcommand of an extension module needs that module in the project config, for example qa-${first}.`);
      return usage(opts, extensions);
    }
    const added = extensions.some((e) => e.targets) ? extensionTargets(extensions, qaConfigOf(opts.config), opts.cwd, opts.processEnv) : {};
    return spec.run(rest, { ...opts, extensions, targets: { ...added, ...opts.targets } });
  }
};

// src/provider.mts
var qaProvider = provider({
  name: "qa",
  requires: ["kernel"],
  config: { section: "qa", schema: qaConfig },
  register(app) {
    const cfg = app.get(CONFIG).section("qa");
    if (cfg.routes && app.config.env === "production") {
      throw new BootError(
        "qa.routes.production",
        `Boot failed in module "qa": key "qa.routes" is on in the production environment. The /__qa routes sign any persona in; turn qa.routes off. Check ${app.config.envFile}.`,
        { context: { module: "qa", key: "qa.routes", envFile: app.config.envFile } }
      );
    }
    if (cfg.routes) app.instance(CLOCK, new ShiftClock(app.get(CLOCK)));
    app.singleton(QA_TARGETS, (c) => createTargetRegistry(c.get(CONFIG).section("qa")));
  }
});

export {
  SUBCOMMANDS,
  qaCommand,
  qaProvider
};
//# sourceMappingURL=chunk-SNDZLC7B.js.map