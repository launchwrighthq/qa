import { D as DeliveryDescriptor, a as Shape, I as Inventory, P as PlannedCapture, b as StateResult, M as Mechanism, U as UnionEntry, F as FailReason, C as Candidate, c as ScanProblem } from './project-CiLPPCxj.cjs';
export { A as ABSENT, d as DeliveryRoute, e as FAIL_REASONS, f as Field, g as IGNORE_TAG, h as IgnoredEntry, i as InputSite, K as KINDS, j as MAX_CANDIDATES, k as MountHints, N as NULL_STATE, O as OutputSite, l as PROVENANCE, R as RouteMap, m as RouteTable, n as STATES_FILE, o as STATE_SUFFIXES, p as ScanResult, q as SourceText, S as StatesScan, r as UnionKind, s as analyzeSources, t as anchorSubjects, u as attachRoutes, v as buildRouteMap, w as candidatePlan, x as candidates, y as describeCandidate, z as fieldValues, B as isProductSource, E as isStateUnionName, G as kindFor, H as mechanismFor, J as normaliseTables, L as plannedCaptures, Q as readAliases, T as readTree, V as renderRouteSummary, W as scanProject, X as scanStates, Y as solve, Z as unreachable, _ as validateInventory, $ as validateShape } from './project-CiLPPCxj.cjs';
import { Q as QaConfig } from './config-Qde0pS0l.cjs';
import { H as Surface, E as EvidenceKind, t as QaSession, a1 as RoutablePage, S as Settle, Q as QaTarget, o as OpenOptions } from './contract-B9QWKAsv.cjs';
import { L as LaunchwrightError } from './errors-DgRPaUlC.cjs';
import 'zod';

/** An inventory from text, validated, or an error that names every problem. */
declare function parseInventory(text: string, source: string): Inventory;
/** The unions that nothing takes and nothing returns. Each fails the run (spec 2.14 rule C1). */
declare function neitherUnions(inv: Pick<Inventory, 'unions'>): UnionEntry[];
/** The issue a `neither` union earns, ready to file by hand. Nothing here opens a connection. */
declare function issueFor(union: UnionEntry): {
    title: string;
    body: string;
};
/** The runner's JSONL. A line that does not parse is reported, never skipped. */
declare function parseResults(text: string): {
    attempts: StateResult[];
    malformed: string[];
};
/** A planned capture joined to its result line, or to the reason it has none. */
type MergedRow = Partial<StateResult> & Partial<PlannedCapture> & {
    id: string;
    ok: boolean;
    reported: boolean;
    extra?: boolean;
    why?: string;
    error?: string | null;
};
/**
 * The state coverage section: a matrix per union, and the heading carries the arithmetic. It
 * counts renderings, not members, so a union may report more rows than members.
 */
declare function renderReport(args: {
    inventory: Pick<Inventory, 'unions'>;
    rows: readonly MergedRow[];
    slug?: string;
    narrowedBy?: string | null;
    notRun?: Partial<Record<Mechanism, string>>;
}): string;
/** A capture group for the intercepted runner: one union, one route, one response. */
interface CaptureGroup {
    id: string;
    union: string;
    leg: string;
    route: string;
    provenance: 'intercepted';
    intercept: {
        url: string;
        container: string;
    };
    settle: DeliveryDescriptor['settle'];
    act?: unknown[];
    verify: {
        module: string;
        export: string;
        async?: boolean;
        args?: unknown[];
    };
    solve?: {
        shape: Shape;
        pivots?: {
            literals: number[];
            names: string[];
        };
        pivotModules?: string[];
        limit?: number;
        batchSize?: number;
    };
    members: {
        id: string;
        member: string | null;
        expect?: string | null;
        subject?: unknown;
    }[];
    contrast?: unknown;
    diffRoot?: string;
    ignoreAttributes?: string[];
    maxSubjectAreaRatio?: number;
    /** The persona the group runs signed in as (`fixture.persona` of the descriptor). */
    persona?: string;
}
/** Every group the intercepted runner can take, and every union it cannot take, with the reason. */
declare function groupsFor(inventory: Pick<Inventory, 'unions'>, captures: readonly PlannedCapture[], defaultLeg: string, surface?: Surface): {
    groups: CaptureGroup[];
    blocked: Record<string, string>;
};
/** The inventory with delivery descriptors attached by union name. */
declare function mergeDelivery(inventory: Inventory, delivery: Record<string, DeliveryDescriptor>): Inventory;
/** A state run plan: the inventory and every capture, before anything renders. */
interface StatesPlan {
    generated: string;
    slug: string;
    source: string;
    scanned: number;
    narrowedBy: string | null;
    inventory: Inventory;
    captures: PlannedCapture[];
}
/** Builds the plan of a run from an inventory, narrowed when files or folders are given. */
declare function buildPlan(args: {
    inventory: Inventory;
    source: string;
    slug: string;
    generated: string;
    narrow?: {
        files?: string[];
        dirs?: string[];
        label: string;
    };
}): StatesPlan;
/**
 * The full report of a run and its exit code: the matrix, the refusals and the `neither` issues.
 * A mechanism that did not run counts against the exit code: coverage it did not measure is
 * coverage the report cannot claim.
 */
declare function finishRun(args: {
    plan: StatesPlan;
    attempts: readonly StateResult[];
    malformed?: readonly string[];
    notRun?: Partial<Record<Mechanism, string>>;
    blocked?: Record<string, string>;
}): {
    lines: string[];
    code: number;
    rows: MergedRow[];
};

/** The detail fields a failure reason carries. */
interface FailureDetail {
    fieldsTried?: string[];
    sameAs?: string | null;
    intended?: string | null;
    actual?: string | null;
    missingProp?: string | null;
}
/** A failure that knows its reason, so nothing has to read its text. */
declare class CaptureFailure extends LaunchwrightError {
    readonly reason: FailReason;
    readonly detail: FailureDetail;
    constructor(reason: FailReason, message: string, detail?: FailureDetail, cause?: unknown);
}
/** A live interception, the corpus it collected, and whether it fired. */
interface Substitution {
    readonly hits: number;
    readonly errors: readonly string[];
    /** The rows the app really received at the container path, in arrival order. */
    readonly corpus: readonly Candidate[];
    /** The whole parsed bodies, to find a named pivot in what the app was sent. */
    readonly bodies: readonly unknown[];
    /** Pass the real response through and only collect. */
    record(): void;
    /** What the next matching response carries. */
    use(subjects: readonly unknown[]): void;
    /** Throws unless the interception fired cleanly since the last `use` or `record`. */
    assertApplied(): void;
    dispose(): Promise<void>;
}
/**
 * Rewrites one list inside the real API response and leaves every other byte alone. A throw in a
 * route handler is lost by the browser runner, so every failure is recorded and `assertApplied`
 * turns it into a failed capture.
 */
declare function installSubstitution(page: RoutablePage, spec: {
    url: string;
    container: string;
}): Promise<Substitution>;
/** One element's identity and its children. The path is derived by the diff, not stored. */
interface TreeNode {
    tag: string;
    /** Tag, sorted attributes and the node's own text. */
    self: string;
    children: TreeNode[];
}
/**
 * Where the state is drawn, found by asking the page what changed. The container is the deepest
 * node whose differing children are exactly `count` elements of one tag: N renderings of one
 * component. No difference is the `identical` finding.
 */
declare function locateSubjects(a: TreeNode, b: TreeNode, count: number): {
    ancestor: number[];
    paths: number[][];
};
/** Records one evidence file in the ledger. The caller knows the leg, the target and the attempt. */
type EvidenceRecorder = (entry: {
    file: string;
    kind: EvidenceKind;
    row: string;
}) => Promise<void>;
/** What a capture run needs besides the session. */
interface CaptureContext {
    /** The absolute project root, for `/@fs` module addresses. */
    projectRoot: string;
    /** The absolute report folder. Images land under `<reportDir>/assets/<slug>/states/`. */
    reportDir: string;
    slug: string;
    record: EvidenceRecorder;
    /** Milliseconds, from the kernel clock. */
    now: () => number;
}
/**
 * Captures every member of one group: a subject image and a context image each, provenance
 * `intercepted`. It returns one result per member, also when the group fails before any picture.
 */
declare function captureGroup(session: QaSession, page: RoutablePage, group: CaptureGroup, ctx: CaptureContext): Promise<{
    results: StateResult[];
    notes: string[];
}>;

interface StateFinding {
    rule: 'C1' | 'C4';
    union: string;
    file: string;
    line: number;
    message: string;
}
/**
 * Rule C1: every visible state comes from a named state union, or carries
 * `@qa-states ignore <reason>`. It fails a `neither` union, an ignore tag without a reason or with
 * another directive, a repeated tag, and two unions of one name.
 */
declare function c1Findings(inventory: Pick<Inventory, 'unions'>, problems: readonly ScanProblem[]): StateFinding[];
/**
 * Rule C4: every route sits in the route table. It fails a union that no route in the tables
 * delivers and no harness can mount: nothing reaches its states. A `neither` union is C1's.
 * The inventory must carry the routes of `scanStates`.
 */
declare function c4Findings(inventory: Pick<Inventory, 'unions'>): StateFinding[];
/** Runs the scan of a project and returns every C1 and C4 finding, sorted by file and line. */
declare function stateFindings(projectRoot: string, config: Pick<QaConfig, 'clientRoots' | 'typeRoots' | 'routeTables'>, generated: string): StateFinding[];

/** The harness route, relative to the surface base (spec 2.7). */
declare const STATES_HARNESS_PATH = "/__states";
/**
 * The address that mounts one component with one set of props, relative to the surface base.
 * The props are JSON in the `props` query value. `width` sets the frame width (`w`).
 */
declare function mountUrl(options: {
    component: string;
    props?: Record<string, unknown>;
    width?: string | number | null;
}): string;
/** One planned capture resolved to a component, a field and props, or to the refusal that says why not. */
interface ResolvedMount {
    capture: PlannedCapture;
    leg: string;
    component: string | null;
    field: string | null;
    props: Record<string, unknown>;
    width: string | null;
    settle: Settle;
    /** The persona the capture runs signed in as (`fixture.persona` of the hints), or null. */
    persona: string | null;
    refusal: CaptureFailure | null;
}
/**
 * Resolves one capture for the harness. Every refusal is `unmountable` or `blocked`, and both are
 * failures: a state that nothing can mount is the finding. The field under test is written last,
 * so no hint can decide the state that the picture carries.
 */
declare function resolveMount(inventory: Pick<Inventory, 'unions'>, capture: PlannedCapture, defaultLeg: string): ResolvedMount;
/**
 * Mounts one capture and photographs it. A target without `evaluate` cannot prove the page is the
 * harness, so it is refused rather than trusted.
 */
declare function captureMounted(session: QaSession, r: ResolvedMount, ctx: {
    reportDir: string;
    slug: string;
    record: EvidenceRecorder;
    now: () => number;
}): Promise<StateResult>;

/** The descriptor files a run reads when `qa.states` names none. Both are optional. */
declare const DEFAULT_DELIVERY_FILE = ".lw/qa/delivery.json";
declare const DEFAULT_MOUNTS_FILE = ".lw/qa/mounts.json";
/** The inventory with each union's delivery descriptor and mount hints from the descriptor files. */
declare function withDescriptors(inventory: Inventory, root: string, config: Pick<QaConfig, 'states'>): Inventory;

/**
 * The route a Mini App persona session opens first. The navigation carries `?qa=<persona>`, and
 * the launch signs the persona in, as on a session row (spec 2.6). A web session signs in when it
 * opens, through `POST /__qa/session`.
 */
declare const PERSONA_LAUNCH_ROUTE = "/";
interface SessionPool {
    /** The open session of a persona, or of no persona for null. It opens on first use, and again after a crash. */
    get(persona: string | null): Promise<QaSession>;
    /** True when the session closed by itself. The next `get` of its persona opens a new one. */
    lost(session: QaSession): boolean;
    /** What the pool did that a reader should know: each reopen, and each failure to close a lost session. */
    readonly notes: string[];
    close(): Promise<void>;
}
/** A pool over one target and leg. `base` is the open options of every session, without the persona. */
declare function sessionPool(target: QaTarget, base: Omit<OpenOptions, 'persona'>): SessionPool;
/** A failed result for a capture that never reached its runner. */
declare function failedResult(capture: Pick<PlannedCapture, 'id' | 'union' | 'member'>, reason: FailReason, error: string): StateResult;
/**
 * Runs captures on the session of a persona. A session that does not open fails each capture as
 * `blocked` with the reason. When the session closed during the work, each failed capture becomes
 * `crashed` with the reason, and the next call opens a new session.
 */
declare function onSession(pool: SessionPool, persona: string | null, captures: readonly Pick<PlannedCapture, 'id' | 'union' | 'member'>[], work: (session: QaSession) => Promise<StateResult[]>): Promise<StateResult[]>;

export { type CaptureContext, CaptureFailure, type CaptureGroup, DEFAULT_DELIVERY_FILE, DEFAULT_MOUNTS_FILE, DeliveryDescriptor, type EvidenceRecorder, FailReason, Inventory, Mechanism, PERSONA_LAUNCH_ROUTE, PlannedCapture, STATES_HARNESS_PATH, ScanProblem, type SessionPool, Shape, type StateFinding, StateResult, type StatesPlan, UnionEntry, buildPlan, c1Findings, c4Findings, captureGroup, captureMounted, failedResult, finishRun, groupsFor, installSubstitution, issueFor, locateSubjects, mergeDelivery, mountUrl, neitherUnions, onSession, parseInventory, parseResults, renderReport, resolveMount, sessionPool, stateFindings, withDescriptors };
