import { ZodType } from 'zod';
import { A as App, W as WorldRegistry } from './types-BNyxx8Kr.cjs';
import { Q as QaConfig } from './config-Qde0pS0l.cjs';
import { L as LedgerEntry, Q as QaTarget } from './contract-B9QWKAsv.cjs';
import { S as StatesScan } from './project-CiLPPCxj.cjs';

/** A module's service provider: it binds services in register() and starts them in boot(). */
interface Provider {
    name: string;
    /** Provider names that must register and boot first. */
    requires?: string[];
    /** The config section of the module. createApp validates it and throws BootError on a bad key. */
    config?: {
        section: string;
        schema: ZodType;
    };
    register(app: App): void;
    boot?(app: App): void | Promise<void>;
    shutdown?(app: App): void | Promise<void>;
}

/** How lw reaches a device: adb, the WebKit inspector of iOS, or WebDriver on a cloud phone. */
type DeviceAccess = 'adb' | 'webkit' | 'webdriver';
/** The traits of one device kind. */
interface DeviceKind {
    readonly access: DeviceAccess;
    /** The `qa.target` driver that runs a QA leg on a device of the kind. */
    readonly target: string;
    /** `adb` only: an AVD on a rig, with the keys `emulatorDeviceKeys`, that lw boots and stops. */
    readonly emulator?: boolean;
    /** `webkit` only: an iOS simulator on a rig, with the keys `simulatorDeviceKeys`. `simctl` takes its screenshots and video. */
    readonly simulator?: boolean;
    /** `webdriver` only: the browser of the cloud phone. */
    readonly browser?: 'chrome' | 'safari';
    /** `webdriver` only: the WebDriver session reads the page console. */
    readonly console?: boolean;
}
/**
 * Adds or replaces a device kind. A config names it in `qa.device.devices.<name>.kind`. `source`
 * records the extension that declares the kind. A call without it leaves the record as it is.
 */
declare function registerDeviceKind(name: string, kind: DeviceKind, source?: string): void;
/** The source of each kind that a source declared, by kind name. */
declare function deviceKindSources(): ReadonlyMap<string, string>;
/** The name of every registered kind, sorted. */
declare function deviceKindNames(): string[];
/** The traits of `kind`. Throws `qa.device.kind` for a kind that no one registered. */
declare function deviceKind(kind: string): DeviceKind;

/** One finding. The command prints it as `<rule> <file>:<line> <message>`. */
interface CheckFinding {
    /** A built-in rule (`C1`, `C3`, `C4`, `S1`, `S3`, `wait`) or the name of an extension rule. */
    rule: string;
    file: string;
    /** 1-based. 0 for a finding about a whole file or folder. */
    line: number;
    message: string;
}
/** What a check rule of an extension gets. */
interface CheckRuleContext {
    root: string;
    config: QaConfig;
    world: WorldRegistry;
    scan: StatesScan;
}
/** A check rule of an extension. Each finding it gives carries the rule name. */
interface CheckRule {
    /** `<prefix>:<rule>`, for example `device:no-raw-adb`. */
    readonly name: string;
    run(ctx: CheckRuleContext): readonly Omit<CheckFinding, 'rule'>[] | Promise<readonly Omit<CheckFinding, 'rule'>[]>;
}

declare const LEDGER_FORMAT = 1;
/** The ledger file. */
interface Ledger {
    format: typeof LEDGER_FORMAT;
    slug: string;
    entries: LedgerEntry[];
}

/** One problem of a report. `row` and `leg` name the evidence it concerns. */
interface ReportProblem {
    /** A built-in code (`ReportProblemCode`) or the name of an extension rule. */
    code: string;
    message: string;
    row?: string;
    leg?: string;
}
/** What a report rule of an extension gets: the report path, the body of each section by number, and the ledger. */
interface ReportRuleContext {
    file: string;
    sections: ReadonlyMap<number, string>;
    ledger: Ledger | null;
}
/** A report rule of an extension. Each problem it gives carries the rule name as its code. */
interface ReportRule {
    /** `<prefix>:<rule>`, for example `device:no-raw-adb`. */
    readonly name: string;
    run(ctx: ReportRuleContext): readonly Omit<ReportProblem, 'code'>[] | Promise<readonly Omit<ReportProblem, 'code'>[]>;
}

/** The options the CLI gives a module command, plus test overrides. */
interface QaCommandOptions {
    /** The project root. */
    cwd: string;
    out: (line: string) => void;
    err: (line: string) => void;
    /** The project config sections. */
    config?: Record<string, unknown>;
    /** The kernel environment name. */
    env?: string;
    /** The booted app, when the CLI gives one. */
    app?: unknown;
    /** The process environment. Default: `process.env`. */
    processEnv?: Record<string, string | undefined>;
    /** Stops a long-running subcommand (`lw qa telegram`, `lw qa sink`). */
    signal?: AbortSignal;
    /**
     * The command the user typed: `lw qa` (the default, the framework CLI) or `lw-qa` (the bin of the
     * library). Every usage, hint and error line prints it.
     */
    commandName?: string;
    /**
     * `qa.target` drivers that a run adds or uses in place of a built-in one, for example
     * `playwright` with a browser binary. `lw qa` adds the targets of the extension modules here.
     */
    targets?: Record<string, QaTarget>;
    /**
     * Extension modules the CLI always has. The `lw-qa` bin gives the intake and device extensions of
     * the library, which have no `qa-<x>` package to load. An enabled config section of the same name wins.
     * The entries of `qa.extensions` load after them. The caller registers a TypeScript loader for them.
     */
    extensions?: readonly QaExtension[];
}
/** A `lw qa <sub>` module: `./qa-<sub>.mts` with this default export. */
interface QaSubcommand {
    name: string;
    summary: string;
    run(args: string[], opts: QaCommandOptions): Promise<number>;
}
declare const SUBCOMMANDS: readonly ["changes", "session", "sweep", "report", "publish", "gc", "check", "world", "fixture", "worktree", "job", "states", "paths", "telegram", "sink", "comments", "consent"];
declare const qaCommand: {
    name: string;
    summary: string;
    run(args: string[], given: QaCommandOptions): Promise<number>;
};

/** What an extension module exports as `qaExtension`. */
interface QaExtension {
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
type QaCheckRule = CheckRule;
/** A rule of `lw qa report check` that an extension gives. */
type QaReportRule = ReportRule;
/** The prefix of an extension module name. */
declare const EXTENSION_PREFIX = "qa-";
/** The extension modules that the config sections enable: each section named `qa-<x>`, sorted. */
declare function extensionNames(sections?: Record<string, unknown>): string[];
/**
 * Loads `qaExtension` of each enabled extension module from the project at `root`: the sections
 * named `qa-<x>`, then the entries of `qa.extensions` in list order. A module that does not load
 * or exports no extension fails with `qa.extension`. A section may replace a `builtin` extension of
 * its name. A `qa.extensions` module whose name another loaded extension holds fails with
 * `qa.extension.clash`.
 */
declare function loadExtensions(root: string, sections?: Record<string, unknown>, builtin?: readonly QaExtension[]): Promise<QaExtension[]>;
/** The targets of every extension. A target name that two extensions give fails with `qa.extension.clash`. */
declare function extensionTargets(extensions: readonly QaExtension[], config: QaConfig, root: string, env?: Readonly<Record<string, string | undefined>>): Record<string, QaTarget>;

export { type CheckFinding as C, type DeviceAccess as D, EXTENSION_PREFIX as E, type Provider as P, type QaExtension as Q, type ReportProblem as R, SUBCOMMANDS as S, type DeviceKind as a, deviceKindNames as b, deviceKindSources as c, deviceKind as d, type QaSubcommand as e, type CheckRuleContext as f, type QaCheckRule as g, type QaCommandOptions as h, type QaReportRule as i, type ReportRuleContext as j, extensionNames as k, extensionTargets as l, loadExtensions as m, qaCommand as q, registerDeviceKind as r };
