// The delivery scan (spec 2.7, 2.14 rule C4): which route renders each state union. The answer is
// read off the app, never written by hand per union, because a hand list goes stale when a feature
// is added and the new feature is then uncovered with nothing saying so.
//
//   1. build the import graph of the client roots and the route table files;
//   2. read each route table in `qa.routeTables` for its page rows;
//   3. resolve each row to the page module it draws;
//   4. a union's routes are the routes whose page reaches the union's anchor file.
//
// A route table row has one of two forms:
//
// - the framework route file (main spec 2.26.3): `g.page('/discover', 'discover')`. The page name
//   is the file `<client root>/pages/<name>.page.tsx`. A `prefix` on an enclosing `group({...})`
//   call is put in front of the path.
// - a router table in JSX: `<Route path="/discover" component={Discover} />`. The component is
//   followed through its import, or through a local constant to the components it mounts or
//   chooses in a JSX attribute.
//
// A union that many pages reach is not a defect. Every route is emitted, nearest first. A union
// that no page reaches gets an empty list and a sentence, never a guess.
import { posix } from 'node:path';
import ts from 'typescript';
import type { Surface } from '../../services/types.mts';
import { type DeliveryRoute, type Inventory, mechanismFor, solveSite, type UnionEntry } from './inventory.mts';
import { parseSource, type SourceText } from './scan.mts';

/** One route table: a file and the surface its routes serve. */
export interface RouteTable {
  file: string;
  surface: Surface;
}

/** `qa.routeTables` as tables. A plain string is a `web` table. */
export function normaliseTables(entries: readonly (string | RouteTable)[]): RouteTable[] {
  return entries.map((entry) => (typeof entry === 'string' ? { file: entry, surface: 'web' } : entry));
}

/** How many hops of local indirection the resolvers follow. The bound stops a cycle. */
const MAX_HOPS = 4;

/** Every module specifier of a file: a static import, an `export ... from` and a dynamic `import()`. */
export function importSpecifiers(sf: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      if (ts.isStringLiteral(node.moduleSpecifier)) found.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [first] = node.arguments;
      if (first && ts.isStringLiteral(first)) found.push(first.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...new Set(found)];
}

/** The suffixes a specifier is tried with, in the order a bundler tries them. */
const CANDIDATES = ['', '.ts', '.tsx', '.mts', '/index.ts', '/index.tsx', '/index.mts'];

/**
 * A specifier resolved to a project-relative file, or null. Null covers a package, a stylesheet,
 * and a broken import, which the type checker owns.
 *
 * @param aliases alias to project-relative folder, for example `{ '@ui': '<client app>/src/ui' }`
 */
export function resolveSpecifier(fromFile: string, specifier: string, files: ReadonlySet<string>, aliases: Readonly<Record<string, string>> = {}): string | null {
  let base: string | null = null;
  if (specifier.startsWith('.')) base = posix.normalize(posix.join(posix.dirname(fromFile), specifier));
  else {
    // The longest alias first, so `@app/ui` wins over `@app`.
    for (const alias of Object.keys(aliases).sort((a, b) => b.length - a.length)) {
      const dir = aliases[alias] as string;
      if (specifier === alias) base = dir;
      else if (specifier.startsWith(`${alias}/`)) base = posix.normalize(`${dir}${specifier.slice(alias.length)}`);
      if (base !== null) break;
    }
  }
  if (base === null) return null;
  // A `.js` specifier names a `.ts` source under NodeNext.
  const stems = /\.[mc]?js$/.test(base) ? [base.replace(/\.([mc]?)js$/, '.$1ts'), base.replace(/\.[mc]?js$/, ''), base] : [base];
  for (const stem of stems) {
    for (const suffix of CANDIDATES) {
      const candidate = `${stem}${suffix}`;
      if (files.has(candidate)) return candidate;
    }
  }
  return null;
}

/** The import graph over the sources: file to the files it imports. */
export function buildGraph(sources: readonly SourceText[], aliases: Readonly<Record<string, string>> = {}): { edges: Map<string, string[]>; parsed: Map<string, ts.SourceFile> } {
  const parsed = new Map(sources.map(({ file, text }) => [file, parseSource(file, text)] as const));
  const files = new Set(parsed.keys());
  const edges = new Map<string, string[]>();
  for (const [file, sf] of parsed) {
    const out: string[] = [];
    for (const specifier of importSpecifiers(sf)) {
      const target = resolveSpecifier(file, specifier, files, aliases);
      if (target !== null && target !== file) out.push(target);
    }
    edges.set(file, [...new Set(out)]);
  }
  return { edges, parsed };
}

/** Every file reachable from a root, with the fewest hops it is reachable in. */
export function reachFrom(edges: ReadonlyMap<string, string[]>, root: string): Map<string, number> {
  const distance = new Map([[root, 0]]);
  const queue = [root];
  while (queue.length > 0) {
    const at = queue.shift() as string;
    const next = (distance.get(at) ?? 0) + 1;
    for (const to of edges.get(at) ?? []) {
      if (distance.has(to)) continue;
      distance.set(to, next);
      queue.push(to);
    }
  }
  return distance;
}

/** The local `const NAME = <expression>` declarations of one file, by name. */
function localConstants(sf: ts.SourceFile): Map<string, ts.Expression> {
  const found = new Map<string, ts.Expression>();
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && !found.has(node.name.text)) {
      found.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** The `function NAME(...) {}` declarations of one file, by name. */
function localFunctions(sf: ts.SourceFile): Map<string, ts.FunctionDeclaration> {
  const found = new Map<string, ts.FunctionDeclaration>();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body && !found.has(node.name.text)) found.set(node.name.text, node);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** What a path expression of one file is read against: its constants, its functions, and its imports. */
export interface PathScope {
  constants: ReadonlyMap<string, ts.Expression>;
  functions: ReadonlyMap<string, ts.FunctionDeclaration>;
  /** The scope of the module that a name of this file comes from, and the name it has there. Null for a local or unknown name. */
  imported(name: string): { scope: PathScope; name: string } | null;
}

/** The scope of one file alone: an imported name stays unknown. */
export function fileScope(sf: ts.SourceFile): PathScope {
  return { constants: localConstants(sf), functions: localFunctions(sf), imported: () => null };
}

/** How each name of a file comes from another module: `import { a as b }`, `import b`, `export { a as b } from` and `export * from`. */
function moduleLinks(sf: ts.SourceFile): { named: Map<string, { specifier: string; name: string }>; star: string[] } {
  const named = new Map<string, { specifier: string; name: string }>();
  const star: string[] = [];
  for (const statement of sf.statements) {
    if (ts.isImportDeclaration(statement) && statement.importClause && ts.isStringLiteral(statement.moduleSpecifier)) {
      const specifier = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (clause.name) named.set(clause.name.text, { specifier, name: 'default' });
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const element of clause.namedBindings.elements) named.set(element.name.text, { specifier, name: (element.propertyName ?? element.name).text });
      }
    }
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      const specifier = statement.moduleSpecifier.text;
      if (!statement.exportClause) star.push(specifier);
      else if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) named.set(element.name.text, { specifier, name: (element.propertyName ?? element.name).text });
      }
    }
  }
  return { named, star };
}

/**
 * The scope of each parsed file, made on first use. An imported name is followed into the file
 * that the specifier resolves to, through a re-export and an `export *` of a barrel file too.
 */
export function moduleScopes(parsed: ReadonlyMap<string, ts.SourceFile>, resolve: (from: string, specifier: string) => string | null): (file: string) => PathScope | null {
  const made = new Map<string, PathScope>();
  const scopeOf = (file: string): PathScope | null => {
    const held = made.get(file);
    if (held) return held;
    const sf = parsed.get(file);
    if (!sf) return null;
    const own = fileScope(sf);
    let links: ReturnType<typeof moduleLinks> | null = null;
    const scope: PathScope = {
      constants: own.constants,
      functions: own.functions,
      imported(name) {
        links ??= moduleLinks(sf);
        const link = links.named.get(name);
        if (link) {
          const target = resolve(file, link.specifier);
          const targetScope = target === null ? null : scopeOf(target);
          return targetScope ? { scope: targetScope, name: link.name } : null;
        }
        for (const specifier of links.star) {
          const target = resolve(file, specifier);
          const targetScope = target === null ? null : scopeOf(target);
          if (targetScope && (targetScope.constants.has(name) || targetScope.functions.has(name))) return { scope: targetScope, name };
        }
        return null;
      },
    };
    made.set(file, scope);
    return scope;
  };
  return scopeOf;
}

/** The expression that declares `name` and the scope it is read in, following imports. */
export function declarationOf(scope: PathScope, name: string, depth = 0): { expression: ts.Expression; scope: PathScope } | null {
  if (depth > MAX_HOPS) return null;
  const local = scope.constants.get(name);
  if (local) return { expression: local, scope };
  const link = scope.imported(name);
  return link ? declarationOf(link.scope, link.name, depth + 1) : null;
}

/** What the scan reads a route expression as: a string, a list, or the members of an object or a `Map`. */
export type ScanValue = string | readonly ScanValue[] | ReadonlyMap<string, ScanValue>;

function isList(value: ScanValue | null | undefined): value is readonly ScanValue[] {
  return Array.isArray(value);
}

function isMembers(value: ScanValue | null | undefined): value is ReadonlyMap<string, ScanValue> {
  return value instanceof Map;
}

/**
 * What a path expression is read with beyond its scope: the parameter values inside a wrapper or
 * callback body, and the wrappers that `qa.routeWrappers` declares (function name to the prefix it adds).
 */
export interface PathEnv {
  bindings?: ReadonlyMap<string, ScanValue>;
  wrappers?: Readonly<Record<string, string>>;
}

type WrapperFunction = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

/** The function declared as `name`, as a declaration or a `const` arrow or function, following imports. */
function functionOf(scope: PathScope, name: string, depth = 0): { fn: WrapperFunction; scope: PathScope } | null {
  if (depth > MAX_HOPS) return null;
  const declared = scope.functions.get(name);
  if (declared) return { fn: declared, scope };
  let constant = scope.constants.get(name);
  while (constant && (ts.isParenthesizedExpression(constant) || ts.isAsExpression(constant) || ts.isSatisfiesExpression(constant))) constant = constant.expression;
  if (constant) return ts.isArrowFunction(constant) || ts.isFunctionExpression(constant) ? { fn: constant, scope } : null;
  const link = scope.imported(name);
  return link ? functionOf(link.scope, link.name, depth + 1) : null;
}

/** A string comparison as true or false, or null when a side does not evaluate. */
function evaluateCondition(node: ts.Expression, scope: PathScope, depth: number, env: PathEnv): boolean | null {
  if (ts.isParenthesizedExpression(node)) return evaluateCondition(node.expression, scope, depth + 1, env);
  if (!ts.isBinaryExpression(node)) return null;
  const op = node.operatorToken.kind;
  const equal = op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.EqualsEqualsToken;
  if (!equal && op !== ts.SyntaxKind.ExclamationEqualsEqualsToken && op !== ts.SyntaxKind.ExclamationEqualsToken) return null;
  const left = evaluatePath(node.left, scope, depth + 1, env);
  const right = evaluatePath(node.right, scope, depth + 1, env);
  if (left === null || right === null) return null;
  return equal ? left === right : left !== right;
}

type Reader<T> = (node: ts.Node | null | undefined, scope: PathScope, depth: number, env: PathEnv) => T | null;

/** The value a function body returns: an expression body, or `if (<comparison>) return ...; return ...;`. */
function evaluateBody<T>(body: ts.ConciseBody | ts.Statement, scope: PathScope, depth: number, env: PathEnv, read: Reader<T>): T | null {
  if (!ts.isBlock(body) && !ts.isReturnStatement(body) && !ts.isIfStatement(body)) return ts.isExpression(body) ? read(body, scope, depth + 1, env) : null;
  const statements = ts.isBlock(body) ? body.statements : [body];
  for (const statement of statements) {
    if (ts.isReturnStatement(statement)) return read(statement.expression, scope, depth + 1, env);
    if (!ts.isIfStatement(statement)) return null;
    const taken = evaluateCondition(statement.expression, scope, depth, env);
    if (taken === null) return null;
    const branch = taken ? statement.thenStatement : statement.elseStatement;
    if (branch === undefined) continue;
    return evaluateBody(branch, scope, depth + 1, env, read);
  }
  return null;
}

/**
 * The address a one-argument wrapper call serves. The wrapper body is read with its parameter
 * bound to the argument, so `localized('/hot')` of `(p) => \`/:lang?${p}\`` gives `/:lang?/hot`.
 * A body the reader cannot follow takes the prefix of `qa.routeWrappers` by function name, else
 * the argument as it is.
 */
function wrappedPath(call: ts.CallExpression, inner: string, scope: PathScope, depth: number, env: PathEnv): string {
  const name = ts.isIdentifier(call.expression) ? call.expression.text : ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : null;
  if (name === null) return inner;
  const found = ts.isIdentifier(call.expression) ? functionOf(scope, name) : null;
  const param = found?.fn.parameters[0]?.name;
  if (found && found.fn.body && param && ts.isIdentifier(param)) {
    const out = evaluateBody(found.fn.body, found.scope, depth + 1, { ...env, bindings: new Map([[param.text, inner]]) }, evaluatePath);
    if (out !== null && out.startsWith('/')) return out;
  }
  const prefix = env.wrappers?.[name];
  return prefix === undefined ? inner : joinPath(prefix.replace(/\/+$/, ''), inner);
}

/** The key of an object member: a name, a quoted or numeric key, or a computed key that evaluates to a string. */
function memberKey(name: ts.PropertyName, scope: PathScope, depth: number, env: PathEnv): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return ts.isComputedPropertyName(name) ? evaluatePath(name.expression, scope, depth + 1, env) : null;
}

/**
 * The members of an object literal, such as a path vocabulary: plain, quoted and computed keys,
 * and the spread of another object. A member whose key or value does not evaluate is left out.
 */
function objectVocabulary(node: ts.ObjectLiteralExpression, scope: PathScope, depth: number, env: PathEnv): Map<string, ScanValue> {
  const members = new Map<string, ScanValue>();
  for (const member of node.properties) {
    if (ts.isSpreadAssignment(member)) {
      const spread = evaluateValue(member.expression, scope, depth + 1, env);
      if (isMembers(spread)) for (const [key, value] of spread) members.set(key, value);
    } else if (ts.isPropertyAssignment(member)) {
      const key = memberKey(member.name, scope, depth, env);
      const value = key === null ? null : evaluateValue(member.initializer, scope, depth + 1, env);
      if (key !== null && value !== null) members.set(key, value);
    }
  }
  return members;
}

/** The elements of an array literal, with each spread of a list expanded. Null when one does not evaluate. */
function listOf(elements: readonly ts.Expression[], scope: PathScope, depth: number, env: PathEnv): ScanValue[] | null {
  const out: ScanValue[] = [];
  for (const element of elements) {
    const spread = ts.isSpreadElement(element);
    const value = evaluateValue(spread ? element.expression : element, scope, depth + 1, env);
    if (value === null || (spread && !isList(value))) return null;
    if (isList(value) && spread) out.push(...value);
    else out.push(value);
  }
  return out;
}

/** The `[key, value]` pairs of a list as members, as `Object.fromEntries` and `new Map` take them. */
function entriesOf(value: ScanValue | null): ReadonlyMap<string, ScanValue> | null {
  if (isMembers(value)) return value;
  if (!isList(value)) return null;
  const members = new Map<string, ScanValue>();
  for (const pair of value) {
    const [key, member] = isList(pair) ? pair : [];
    if (typeof key !== 'string' || member === undefined) return null;
    members.set(key, member);
  }
  return members;
}

/** `list.map(cb)`: the callback body read once per element, with its first parameter bound to the element. */
function mapped(list: ts.Expression, callback: ts.Expression, scope: PathScope, depth: number, env: PathEnv): ScanValue[] | null {
  const elements = evaluateValue(list, scope, depth + 1, env);
  const inline = ts.isArrowFunction(callback) || ts.isFunctionExpression(callback);
  const found = inline ? { fn: callback, scope } : ts.isIdentifier(callback) ? functionOf(scope, callback.text) : null;
  const param = found?.fn.parameters[0]?.name;
  if (!isList(elements) || !found?.fn.body || !param || !ts.isIdentifier(param)) return null;
  // An inline callback still sees the bindings of the body around it.
  const outer = inline ? [...(env.bindings ?? [])] : [];
  const out: ScanValue[] = [];
  for (const element of elements) {
    const value = evaluateBody(found.fn.body, found.scope, depth + 1, { ...env, bindings: new Map([...outer, [param.text, element]]) }, evaluateValue);
    if (value === null) return null;
    out.push(value);
  }
  return out;
}

/** `new Map(pairs)` as its members, or null for any other expression. */
function newMap(node: ts.Expression, scope: PathScope, depth: number, env: PathEnv): ReadonlyMap<string, ScanValue> | null {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== 'Map') return null;
  const [pairs] = node.arguments ?? [];
  return pairs === undefined ? new Map() : entriesOf(evaluateValue(pairs, scope, depth + 1, env));
}

/**
 * The list or object calls the scan reads: `list.map(cb)`, `Object.keys`, `Object.values`,
 * `Object.fromEntries`, and `.keys()` and `.values()` of a `new Map(...)`. Undefined for any other call.
 */
function collectionCall(node: ts.CallExpression, scope: PathScope, depth: number, env: PathEnv): ScanValue | null | undefined {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const method = callee.name.text;
  const [first] = node.arguments;
  if (ts.isIdentifier(callee.expression) && callee.expression.text === 'Object') {
    if (first === undefined || node.arguments.length !== 1) return undefined;
    const owner = evaluateValue(first, scope, depth + 1, env);
    if (method === 'fromEntries') return entriesOf(owner);
    if (method === 'keys') return isMembers(owner) ? [...owner.keys()] : null;
    if (method === 'values') return isMembers(owner) ? [...owner.values()] : null;
    return undefined;
  }
  if (method === 'map' && first !== undefined && node.arguments.length === 1) return mapped(callee.expression, first, scope, depth, env);
  if ((method === 'keys' || method === 'values') && node.arguments.length === 0) {
    const map = newMap(callee.expression, scope, depth, env);
    if (map === null) return undefined;
    return method === 'keys' ? [...map.keys()] : [...map.values()];
  }
  return undefined;
}

/**
 * A route expression as a value: a string, a list or an object. It reads a name, `ROUTES.a.b` and
 * `ROUTES['k']`, an array literal with spreads, an object literal, and the calls of `collectionCall`.
 * Every other expression is a path (`evaluatePath`). Nothing is run: a callback body is read with
 * its parameter bound to each element.
 */
export function evaluateValue(node: ts.Node | null | undefined, scope: PathScope, depth = 0, env: PathEnv = {}): ScanValue | null {
  if (!node || depth > MAX_HOPS * 4) return null;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return evaluateValue(node.expression, scope, depth + 1, env);
  if (ts.isIdentifier(node)) {
    const bound = env.bindings?.get(node.text);
    if (bound !== undefined) return bound;
    const declared = declarationOf(scope, node.text);
    return declared ? evaluateValue(declared.expression, declared.scope, depth + 1, env) : null;
  }
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const key = ts.isPropertyAccessExpression(node) ? node.name.text : evaluatePath(node.argumentExpression, scope, depth + 1, env);
    const owner = key === null ? null : evaluateValue(node.expression, scope, depth + 1, env);
    return key !== null && isMembers(owner) ? (owner.get(key) ?? null) : null;
  }
  if (ts.isArrayLiteralExpression(node)) return listOf(node.elements, scope, depth, env);
  if (ts.isObjectLiteralExpression(node)) return objectVocabulary(node, scope, depth, env);
  if (ts.isCallExpression(node)) {
    const collection = collectionCall(node, scope, depth, env);
    if (collection !== undefined) return collection;
  }
  // Same depth: evaluatePath hands back only the kinds read above, so this cannot loop.
  return evaluatePath(node, scope, depth, env);
}

/**
 * A path expression as the address it serves, or null. It reads a literal, a name or a member
 * that `evaluateValue` reads to a string, a template, a `+` join, a `?:` on a string comparison,
 * and a one-argument wrapper call such as `localized('/hot')`, in this file or in the module that
 * a name is imported from. A wrapper is read only when its argument is an address (starts with `/`).
 */
export function evaluatePath(node: ts.Node | null | undefined, scope: PathScope, depth = 0, env: PathEnv = {}): string | null {
  if (!node || depth > MAX_HOPS * 4) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return evaluatePath(node.expression, scope, depth + 1, env);
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const value = evaluateValue(node, scope, depth, env);
    return typeof value === 'string' ? value : null;
  }
  if (ts.isTemplateExpression(node)) {
    let out = node.head.text;
    for (const span of node.templateSpans) {
      const part = evaluatePath(span.expression, scope, depth + 1, env);
      if (part === null) return null;
      out += part + span.literal.text;
    }
    return out;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = evaluatePath(node.left, scope, depth + 1, env);
    const right = left === null ? null : evaluatePath(node.right, scope, depth + 1, env);
    return left === null || right === null ? null : left + right;
  }
  if (ts.isConditionalExpression(node)) {
    const taken = evaluateCondition(node.condition, scope, depth, env);
    return taken === null ? null : evaluatePath(taken ? node.whenTrue : node.whenFalse, scope, depth + 1, env);
  }
  if (ts.isCallExpression(node) && node.arguments.length === 1) {
    const inner = evaluatePath(node.arguments[0], scope, depth + 1, env);
    return inner !== null && inner.startsWith('/') ? wrappedPath(node, inner, scope, depth, env) : null;
  }
  return null;
}

/**
 * A path with a required `:param` cannot be opened without a value the scan does not have. An
 * optional `:param?` can: the address leaves it out.
 */
export function isDynamicPath(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith(':') && !segment.endsWith('?'));
}

/** One row of a route table. */
export interface RouteRow {
  path: string | null;
  /** JSX form: the identifier the row draws. */
  component: string | null;
  /** Framework form: the page name, for example `auth/sign-in`. */
  pageName: string | null;
  /** The path expression as written, for a row whose path did not resolve. */
  source: string;
  dynamic: boolean;
}

/** The `prefix` of every enclosing `group({ prefix })` call, outermost first. */
function groupPrefix(node: ts.Node, scope: PathScope, env: PathEnv): string {
  const prefixes: string[] = [];
  let at: ts.Node | undefined = node.parent;
  while (at) {
    if (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression) && at.expression.name.text === 'group') {
      const [options] = at.arguments;
      if (options && ts.isObjectLiteralExpression(options)) {
        for (const property of options.properties) {
          if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === 'prefix') {
            const value = evaluatePath(property.initializer, scope, 0, env);
            if (value) prefixes.unshift(value.replace(/\/+$/, ''));
          }
        }
      }
    }
    at = at.parent;
  }
  return prefixes.join('');
}

function joinPath(prefix: string, path: string): string {
  if (prefix === '') return path;
  return path === '/' ? prefix : `${prefix}${path}`;
}

/**
 * Every page row of a route table. A catch-all `*` is left out: it answers every address, and a
 * route list that began with it would rank the one screen nobody can ask for first. `scope` reads
 * the path names; the default reads the file alone, so a name imported from another module stays unresolved.
 */
export function routeRows(sf: ts.SourceFile, scope: PathScope = fileScope(sf), env: PathEnv = {}): RouteRow[] {
  const rows: RouteRow[] = [];
  const pushValue = (raw: string | null, source: string, component: string | null, pageName: string | null, prefix: string): void => {
    if (raw === '*') return;
    const path = raw === null ? null : joinPath(prefix, raw);
    rows.push({ path, component, pageName, source, dynamic: path === null ? false : isDynamicPath(path) });
  };
  const sourceOf = (node: ts.Node | null): string => (node ? node.getText(node.getSourceFile()) : '<no path>');
  const push = (pathNode: ts.Node | null, component: string | null, pageName: string | null, prefix: string): void => {
    pushValue(evaluatePath(pathNode, scope, 0, env), sourceOf(pathNode), component, pageName, prefix);
  };
  // A list of paths gives one row per path. Any other value gives one row, unresolved unless it is a path outside a spread.
  const pushPaths = (pathNode: ts.Node | null, component: string | null, at: PathScope, spread = false): void => {
    const value = evaluateValue(pathNode, at, 0, env);
    if (isList(value) && value.every((one): one is string => typeof one === 'string')) for (const one of value) pushValue(one, sourceOf(pathNode), component, null, '');
    else pushValue(typeof value === 'string' && !spread ? value : null, sourceOf(pathNode), component, null, '');
  };
  const pushElements = (elements: readonly ts.Expression[], component: string | null, at: PathScope): void => {
    for (const one of elements) {
      if (ts.isSpreadElement(one)) pushPaths(one.expression, component, at, true);
      else pushPaths(one, component, at);
    }
  };
  const visit = (node: ts.Node): void => {
    // The framework form: `<group>.page(path, 'page/name')`.
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'page' && node.arguments.length >= 2) {
      const [pathNode, nameNode] = node.arguments;
      const pageName = nameNode && (ts.isStringLiteral(nameNode) || ts.isNoSubstitutionTemplateLiteral(nameNode)) ? nameNode.text : null;
      push(pathNode ?? null, null, pageName, groupPrefix(node, scope, env));
    }
    // The JSX form: `<Route path={...} component={X} />`.
    const opening = ts.isJsxSelfClosingElement(node) ? node : ts.isJsxElement(node) ? node.openingElement : null;
    if (opening && ts.isIdentifier(opening.tagName) && opening.tagName.text === 'Route') {
      const attributes = new Map<string, ts.Node | null>();
      for (const attribute of opening.attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name) || !attribute.initializer) continue;
        const value = attribute.initializer;
        attributes.set(attribute.name.text, ts.isJsxExpression(value) ? (value.expression ?? null) : ts.isStringLiteral(value) ? value : null);
      }
      const componentNode = attributes.get('component') ?? null;
      const component = componentNode && ts.isIdentifier(componentNode) ? componentNode.text : null;
      const pathNode = attributes.get('path') ?? null;
      const declared = pathNode && ts.isIdentifier(pathNode) ? declarationOf(scope, pathNode.text) : null;
      // A router takes an array of paths too: one row per element, read in the file that declares the array.
      if (declared && ts.isArrayLiteralExpression(declared.expression)) pushElements(declared.expression.elements, component, declared.scope);
      else if (pathNode && ts.isArrayLiteralExpression(pathNode)) pushElements(pathNode.elements, component, scope);
      else pushPaths(pathNode, component, scope);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return rows;
}

/** Where a file's imported names come from: name to specifier. */
export function importedNames(sf: ts.SourceFile): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && node.importClause && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      const clause = node.importClause;
      if (clause.name) found.set(clause.name.text, specifier);
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) found.set(bindings.name.text, specifier);
      if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) found.set(element.name.text, specifier);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** The tag names of every JSX element under a node: what it mounts, which beats what it mentions. */
function jsxTagsIn(node: ts.Node): Set<string> {
  const found = new Set<string>();
  const visit = (child: ts.Node): void => {
    const opening = ts.isJsxSelfClosingElement(child) ? child : ts.isJsxElement(child) ? child.openingElement : null;
    if (opening && ts.isIdentifier(opening.tagName)) found.add(opening.tagName.text);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** The names an attribute expression chooses between: a bare name, both branches of `?:`, both sides of `&&` and `||`. */
function chosenNames(node: ts.Expression, found: Set<string>): void {
  if (ts.isParenthesizedExpression(node)) chosenNames(node.expression, found);
  else if (ts.isIdentifier(node)) found.add(node.text);
  else if (ts.isConditionalExpression(node)) {
    chosenNames(node.whenTrue, found);
    chosenNames(node.whenFalse, found);
  } else if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
    chosenNames(node.left, found);
    chosenNames(node.right, found);
  }
}

/**
 * The component names in the JSX attribute expressions under a node, as in
 * `<Dynamic component={wide ? Wide : Narrow} />`. A name that starts lowercase is a value, as JSX
 * reads a lowercase tag as an intrinsic element.
 */
function jsxAttributeNamesIn(node: ts.Node): Set<string> {
  const found = new Set<string>();
  const visit = (child: ts.Node): void => {
    if (ts.isJsxAttribute(child) && child.initializer && ts.isJsxExpression(child.initializer) && child.initializer.expression) chosenNames(child.initializer.expression, found);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return new Set([...found].filter((name) => /^[A-Z]/.test(name)));
}

/** The local constants and function declarations of one file, by name: what a row's component can be. */
function localDeclarations(sf: ts.SourceFile): Map<string, ts.Node> {
  const found = new Map<string, ts.Node>(localConstants(sf));
  for (const statement of sf.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && !found.has(statement.name.text)) found.set(statement.name.text, statement);
  }
  return found;
}

/** The names of the local helpers a node calls: `homeRoute('hot')` draws what `homeRoute` returns. */
function localCalleesIn(node: ts.Node, locals: ReadonlyMap<string, ts.Node>): Set<string> {
  const found = new Set<string>();
  const visit = (child: ts.Node): void => {
    if (ts.isCallExpression(child) && ts.isIdentifier(child.expression) && locals.has(child.expression.text)) found.add(child.expression.text);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
 * The page modules a JSX row's component draws. An imported component is its file. A local
 * constant or function is followed to the imported components its JSX mounts or chooses in a JSX
 * attribute, and through the local helpers it calls, up to `MAX_HOPS` hops.
 */
export function componentPages(component: string | null, sf: ts.SourceFile, resolve: (specifier: string) => string | null, seen = new Set<string>(), depth = 0): string[] {
  if (component === null || seen.has(component) || depth > MAX_HOPS) return [];
  seen.add(component);
  const imports = importedNames(sf);
  const specifier = imports.get(component);
  if (specifier !== undefined) {
    const file = resolve(specifier);
    return file === null ? [] : [file];
  }
  const locals = localDeclarations(sf);
  const declaration = locals.get(component);
  if (!declaration) return [];
  const pages: string[] = [];
  for (const name of new Set([...jsxTagsIn(declaration), ...jsxAttributeNamesIn(declaration), ...localCalleesIn(declaration, locals)])) {
    if (name === component) continue;
    pages.push(...componentPages(name, sf, resolve, seen, depth + 1));
  }
  return [...new Set(pages)];
}

/** The suffixes of a page file (main spec 2.24.3: `<client root>/pages/<path>.page.tsx`, the root `{app:client}/src` of `qa.clientRoots`). */
const PAGE_SUFFIXES = ['.page.tsx', '.page.ts', '.page.mts', '.page.jsx'];

/** The page file of a framework page name, under the first client root that has it. */
export function pageFileFor(pageName: string, pageRoots: readonly string[], files: ReadonlySet<string>): string | null {
  for (const root of pageRoots) {
    for (const suffix of PAGE_SUFFIXES) {
      const candidate = posix.join(root, 'pages', `${pageName}${suffix}`);
      if (files.has(candidate)) return candidate;
    }
  }
  return null;
}

/** One table of the route map, as the summary prints it. */
export interface TableSummary {
  file: string;
  surface: Surface;
  found: boolean;
  rows: number;
  resolved: number;
  unresolved: string[];
  pageless: string[];
}

export interface RouteMapUnion {
  union: string;
  kind: UnionEntry['kind'];
  mechanism: ReturnType<typeof mechanismFor>;
  anchor: string;
  members: string[];
  routes: DeliveryRoute[];
  why?: string;
}

export interface RouteMap {
  generated: string;
  tables: TableSummary[];
  unions: RouteMapUnion[];
}

/**
 * The file a union's route is derived from: the module of the function that computes it, else its
 * own declaration. A page that can show a computed state imports the code that computes it, while
 * a type file is often shared by many unrelated screens.
 */
export function anchorFor(union: Pick<UnionEntry, 'outputs' | 'file'>): string {
  const site = solveSite(union) ?? union.outputs[0] ?? null;
  return site?.file ?? union.file;
}

function noRouteReason(anchor: string, tables: readonly TableSummary[]): string {
  if (tables.every((t) => !t.found)) {
    return `no route table could be read (${tables.map((t) => t.file).join(', ') || 'none configured'}), so no route was derived. Check qa.routeTables`;
  }
  if (tables.every((t) => t.rows === 0)) return 'the route tables hold no page row, so no route was derived for anything';
  return `no page in the route tables reaches ${anchor} through the import graph. Either nothing mounts this code, or a component draws it that the tables reach in another way`;
}

/**
 * The route map: every union, and every address that draws it, nearest first. Pure and without I/O.
 *
 * @param sources the client sources and the route table files
 * @param pageRoots the client roots that hold `pages/`
 */
export function buildRouteMap(input: {
  inventory: Pick<Inventory, 'unions'>;
  sources: readonly SourceText[];
  tables: readonly RouteTable[];
  pageRoots: readonly string[];
  aliases?: Readonly<Record<string, string>>;
  /** `qa.routeWrappers`: the prefix a path wrapper adds, by function name, for a wrapper whose body the scan cannot read. */
  wrappers?: Readonly<Record<string, string>>;
  generated: string;
}): RouteMap {
  const aliases = input.aliases ?? {};
  const { edges, parsed } = buildGraph(input.sources, aliases);
  const files = new Set(parsed.keys());
  const scopeOf = moduleScopes(parsed, (from, specifier) => resolveSpecifier(from, specifier, files, aliases));

  const tables = input.tables.map((table) => {
    const sf = parsed.get(table.file);
    if (!sf) return { table, found: false, routes: [] as { path: string | null; dynamic: boolean; source: string; pages: string[] }[] };
    const resolve = (specifier: string): string | null => resolveSpecifier(table.file, specifier, files, aliases);
    const routes = routeRows(sf, scopeOf(table.file) ?? fileScope(sf), { wrappers: input.wrappers ?? {} }).map((row) => ({
      path: row.path,
      dynamic: row.dynamic,
      source: row.source,
      pages:
        row.pageName !== null
          ? [pageFileFor(row.pageName, input.pageRoots, files)].filter((f): f is string => f !== null)
          : componentPages(row.component, sf, resolve),
    }));
    return { table, found: true, routes };
  });
  const summaries: TableSummary[] = tables.map(({ table, found, routes }) => ({
    file: table.file,
    surface: table.surface,
    found,
    rows: routes.length,
    resolved: routes.filter((r) => r.path !== null).length,
    unresolved: routes.filter((r) => r.path === null).map((r) => r.source),
    pageless: routes.filter((r) => r.path !== null && r.pages.length === 0).map((r) => r.path as string),
  }));

  // One walk per page, because a page that two tables mount is one walk.
  const reach = new Map<string, Map<string, number>>();
  for (const { routes } of tables) for (const route of routes) for (const page of route.pages) if (!reach.has(page)) reach.set(page, reachFrom(edges, page));

  const unions = input.inventory.unions.map((union): RouteMapUnion => {
    const anchor = anchorFor(union);
    const found: DeliveryRoute[] = [];
    for (const { table, routes } of tables) {
      for (const route of routes) {
        if (route.path === null) continue;
        let best: number | null = null;
        let page: string | null = null;
        for (const candidate of route.pages) {
          const distance = reach.get(candidate)?.get(anchor);
          if (distance === undefined) continue;
          if (best === null || distance < best) {
            best = distance;
            page = candidate;
          }
        }
        if (best === null || page === null) continue;
        found.push({ surface: table.surface, route: route.path, page, distance: best, dynamic: route.dynamic, reaches: reach.get(page)?.size ?? 0 });
      }
    }
    // Nearest first, then the narrowest page: a route that reaches fewer files is the more specific claim.
    found.sort((a, b) => a.distance - b.distance || a.reaches - b.reaches || a.surface.localeCompare(b.surface) || a.route.localeCompare(b.route));
    return {
      union: union.name,
      kind: union.kind,
      mechanism: mechanismFor(union.kind),
      anchor,
      members: union.members,
      routes: found,
      ...(found.length === 0 ? { why: noRouteReason(anchor, summaries) } : {}),
    };
  });
  return { generated: input.generated, tables: summaries, unions };
}

/** The inventory with each union's routes, and the reason when it has none. */
export function attachRoutes<I extends Pick<Inventory, 'unions'>>(inventory: I, map: RouteMap): I {
  const byName = new Map(map.unions.map((u) => [u.union, u]));
  return {
    ...inventory,
    unions: inventory.unions.map((union) => {
      const mine = byName.get(union.name);
      if (!mine) return union;
      const next = { ...union, routes: mine.routes };
      if (mine.why === undefined) delete next.why;
      else next.why = mine.why;
      return next;
    }),
  };
}

/**
 * The aliases of a tsconfig `compilerOptions.paths` map, as project-relative folders. `@ui/*` to
 * `./src/ui/*` gives `{ '@ui': '<dir>/src/ui' }`. Only the first target of each key is used.
 *
 * @param text the tsconfig text; comments and trailing commas are allowed
 * @param dir the project-relative folder of the tsconfig file
 */
export function aliasesFromTsconfig(text: string, dir: string): Record<string, string> {
  const parsed = ts.parseConfigFileTextToJson('tsconfig.json', text);
  const options = (parsed.config as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | undefined)?.compilerOptions;
  const base = posix.join(dir, options?.baseUrl ?? '.');
  const out: Record<string, string> = {};
  for (const [key, targets] of Object.entries(options?.paths ?? {})) {
    const [target] = targets;
    if (target === undefined) continue;
    const alias = key.replace(/\/\*$/, '');
    out[alias] = posix.normalize(posix.join(base, target.replace(/\/\*$/, '')));
  }
  return out;
}

/** The summary a person reads: one block per union, and a sentence where there is no route. */
export function renderRouteSummary(map: RouteMap): string {
  const out: string[] = [];
  for (const table of map.tables) {
    if (!table.found) {
      out.push(`${table.file}  ${table.surface}  not found`);
      continue;
    }
    const extra = [
      table.unresolved.length > 0 ? `unresolved: ${table.unresolved.join(', ')}` : '',
      table.pageless.length > 0 ? `no page module: ${table.pageless.join(', ')}` : '',
    ].filter(Boolean);
    out.push(`${table.file}  ${table.surface}  ${table.resolved} of ${table.rows} route(s) resolved${extra.length > 0 ? `; ${extra.join('; ')}` : ''}`);
  }
  out.push('');
  for (const union of map.unions) {
    out.push(`${union.union}  (${union.kind}, ${union.mechanism ?? 'no mechanism'})  ${union.anchor}`);
    if (union.routes.length === 0) out.push(`    no route: ${union.why ?? 'none'}`);
    for (const route of union.routes.slice(0, 8)) {
      out.push(`    ${route.surface.padEnd(8)} ${route.route.padEnd(28)} ${route.dynamic ? 'dynamic ' : '        '}d=${route.distance}  ${route.page ?? ''}`);
    }
    if (union.routes.length > 8) out.push(`    and ${union.routes.length - 8} more`);
  }
  return out.join('\n');
}
