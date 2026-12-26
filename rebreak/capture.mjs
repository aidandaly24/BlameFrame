import ts from 'typescript';

const actions = new Set(['click', 'dblclick', 'fill', 'check', 'uncheck', 'selectOption', 'press', 'hover']);
const selectors = new Set(['getByRole', 'getByLabel', 'getByText', 'getByTestId', 'locator', 'getByPlaceholder', 'getByTitle', 'getByAltText']);
const refinements = new Set(['first', 'last', 'nth', 'filter']);

function requireShape(ok, why = 'Unsupported Playwright syntax. Use straight-line awaited actions with literal arguments.') {
  if (!ok) throw new Error(why);
}

// Only take code immediately under a CLI action heading. Page titles, snapshots
// and unrelated fenced blocks are untrusted metadata, never instructions.
function snippets(source) {
  requireShape(typeof source === 'string' && source.length <= 1_000_000, 'Expected at most 1 MB of Playwright text.');
  const lines = source.trim().split(/\r?\n/);
  if (!lines[0].startsWith('### ')) return [source];
  const blocks = [];
  const end = /^\x60{3}\s*$/;
  const invalid = 'Incomplete or failed playwright-cli output. Supply complete Ran Playwright code blocks.';
  for (let i = 0; i < lines.length; i++) {
    if (/^### Ran Playwright code\s*$/.test(lines[i])) {
      requireShape(/^\x60{3}(?:js|javascript|ts|typescript)?\s*$/.test(lines[++i] ?? ''), invalid);
      const start = ++i;
      while (i < lines.length && !end.test(lines[i])) i++;
      requireShape(i < lines.length && i > start, invalid);
      blocks.push(lines.slice(start, i).join('\n'));
    } else if (/^### Snapshot(?: changes since)?(?: r\d+)?\s*$/.test(lines[i])
      && /^\x60{3}(?:diff|yaml)\s*$/.test(lines[i + 1] ?? '')) {
      // A click can add an accessibility-tree diff after the generated code.
      // Treat the entire fenced region as opaque, including page-controlled text.
      i += 2;
      while (i < lines.length && !end.test(lines[i])) i++;
      requireShape(i < lines.length, invalid);
    } else {
      requireShape(!/^(?:### (?:Error|Ran Playwright)|\s*(?:\x60{3}|await\b|test\s*\())/i.test(lines[i]), invalid);
    }
  }
  requireShape(blocks.length, invalid);
  return blocks;
}

function statements(source) {
  const file = ts.createSourceFile('flow.ts', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  requireShape(!file.parseDiagnostics.length, 'Invalid Playwright syntax. Check the input and closing quotes.');
  return [...file.statements];
}

function testBody(body) {
  const imported = body.length && ts.isImportDeclaration(body[0]);
  if (imported) {
    const { importClause, moduleSpecifier, attributes } = body.shift();
    const bindings = importClause?.namedBindings;
    requireShape(!attributes && ts.isStringLiteral(moduleSpecifier) && moduleSpecifier.text === '@playwright/test'
      && !importClause?.name && !importClause?.isTypeOnly && bindings && ts.isNamedImports(bindings)
      && bindings.elements.some(b => b.name.text === 'test')
      && bindings.elements.every(b => !b.propertyName && !b.isTypeOnly && ['expect', 'test'].includes(b.name.text)));
  }
  const expr = body[0]?.expression;
  if (!expr || !ts.isCallExpression(expr) || !ts.isIdentifier(expr.expression) || expr.expression.text !== 'test') {
    requireShape(!imported);
    return body;
  }
  requireShape(body.length === 1 && ts.isExpressionStatement(body[0]), 'Capture one test at a time.');
  const [title, fn] = expr.arguments;
  requireShape(!expr.questionDotToken && !expr.typeArguments && expr.arguments.length === 2
    && ts.isStringLiteralLike(title) && ts.isArrowFunction(fn) && ts.isBlock(fn.body)
    && fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword) && fn.parameters.length === 1);
  const param = fn.parameters[0];
  requireShape(!param.initializer && !param.dotDotDotToken && ts.isObjectBindingPattern(param.name)
    && param.name.elements.length === 1);
  const binding = param.name.elements[0];
  requireShape(ts.isBindingElement(binding) && !binding.propertyName && !binding.initializer && !binding.dotDotDotToken
    && ts.isIdentifier(binding.name) && binding.name.text === 'page');
  return fn.body.statements;
}

const sensitive = /pass(?:word|wd|code)|pwd\b|secret|token|api[-_ ]?key|private[-_ ]?key|authorization|(?:^|\W)(?:otp|pin|cvc|cvv|ssn)\b|one[-_ ]?time|card[-_ ]?number/i;
const credential = /bearer\s+\S+|(?:github_pat_|gh[pousr]_|sk[-_]|AKIA|eyJ[\w-]+\.)[\w.-]{8,}|:\/\/[^/\s]*@|(?:pass(?:word|wd)?|secret|token|api[-_ ]?key|auth|cookie|session|signature|code|key)\s*[:=]|[A-Za-z0-9_-]{40,}/i;
const privateInput = 'Possible credential detected. Remove secrets and use synthetic fixture data.';

function safeText(text) {
  let decoded = text;
  for (let i = 0; i < 3; i++) {
    requireShape(!credential.test(decoded) && !decoded.includes('\0'), privateInput);
    if (!/%[0-9a-f]{2}/i.test(decoded)) break;
    try { decoded = decodeURIComponent(decoded); } catch { throw new Error(privateInput); }
  }
  requireShape(!/%[0-9a-f]{2}/i.test(decoded), privateInput);
  return text;
}

function route(value, context) {
  const invalid = 'Use an HTTP(S) URL or an app path without credentials or a second origin.';
  requireShape(typeof value === 'string' && value && !/[\x00-\x20\\]/.test(value) && !value.startsWith('//'), invalid);
  const absolute = /^https?:\/\/[^/]/i.test(value);
  requireShape(absolute || !/^[\w+.-]+:/.test(value), invalid);
  let url;
  try { url = new URL(value, 'https://rebreak.invalid/'); } catch { throw new Error(invalid); }
  requireShape(!url.username && !url.password && !url.pathname.startsWith('//'), invalid);
  if (absolute) {
    requireShape(!context.origin || context.origin === url.origin, invalid);
    context.origin = url.origin;
  }
  for (const [key, val] of url.searchParams) {
    requireShape(!sensitive.test(key) && !/auth|session|cookie|sign|^sig$|^key$|^code$/i.test(key), privateInput);
    safeText(val);
  }
  return url.pathname + url.search + url.hash;
}

function literal(node, depth = 0) {
  requireShape(depth <= 2);
  if (ts.isStringLiteralLike(node)) return safeText(node.text);
  if (ts.isNumericLiteral(node) && Number.isSafeInteger(Number(node.text))) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(n => literal(n, depth + 1));
  requireShape(ts.isObjectLiteralExpression(node));
  const obj = Object.create(null);
  for (const prop of node.properties) {
    requireShape(ts.isPropertyAssignment(prop) && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)));
    const key = prop.name.text;
    requireShape(!Object.hasOwn(obj, key) && key !== '__proto__');
    obj[key] = literal(prop.initializer, depth + 1);
  }
  return obj;
}

function options(value, schema) {
  requireShape(value && typeof value === 'object' && !Array.isArray(value));
  for (const [key, item] of Object.entries(value)) {
    requireShape(Object.hasOwn(schema, key) && typeof item === schema[key], 'Unsupported Playwright option or value.');
  }
}

function call(node) {
  requireShape(ts.isCallExpression(node) && !node.typeArguments && !node.questionDotToken
    && ts.isPropertyAccessExpression(node.expression) && !node.expression.questionDotToken
    && ts.isIdentifier(node.expression.name));
  return { receiver: node.expression.expression, method: node.expression.name.text, args: node.arguments.map(n => literal(n)) };
}

function render({ method, args }) {
  return '.' + method + '(' + args.map(v => JSON.stringify(v)).join(', ') + ')';
}

function locatorFrom(node) {
  const steps = [];
  const filter = { hasText: 'string', hasNotText: 'string', visible: 'boolean' };
  while (ts.isCallExpression(node)) {
    const { receiver, method, args } = call(node);
    const [first, second] = args;
    requireShape(steps.length < 32, 'Locator chain too long.');
    if (selectors.has(method)) {
      requireShape(typeof first === 'string' && args.length <= 2);
      if (args.length === 2) {
        requireShape(method !== 'getByTestId');
        if (method === 'getByRole') {
          options(second, { name: 'string', exact: 'boolean', checked: 'boolean', disabled: 'boolean',
            expanded: 'boolean', includeHidden: 'boolean', level: 'number', pressed: 'boolean', selected: 'boolean' });
        } else if (method === 'locator') options(second, { hasText: 'string', hasNotText: 'string' });
        else options(second, { exact: 'boolean' });
      }
    } else if (method === 'filter') {
      requireShape(args.length === 1);
      options(first, filter);
    } else if (method === 'nth') requireShape(args.length === 1 && typeof first === 'number');
    else requireShape((method === 'first' || method === 'last') && !args.length);
    steps.unshift({ method, args });
    node = receiver;
  }
  requireShape(ts.isIdentifier(node) && node.text === 'page' && selectors.has(steps[0]?.method), 'Expected a page locator.');
  return { steps, code: 'page' + steps.map(render).join('') };
}

export function parseLocator(source) {
  requireShape(typeof source === 'string' && source.length <= 16_384, 'Expected a short page locator.');
  const body = statements(source);
  requireShape(body.length === 1 && ts.isExpressionStatement(body[0]), 'Expected a single page locator.');
  return locatorFrom(body[0].expression);
}

function validateInput(method, args, locator) {
  if (method === 'selectOption') {
    requireShape(args.length === 1);
    for (const item of Array.isArray(args[0]) ? args[0] : args) {
      if (typeof item === 'string') continue;
      options(item, { label: 'string', value: 'string', index: 'number' });
      requireShape(Object.keys(item).length === 1);
    }
  } else if (method === 'press' || method === 'fill') requireShape(args.length === 1 && typeof args[0] === 'string');
  else requireShape(!args.length, 'Unsupported action arguments. Remove Playwright options before capturing.');
  if (args.length) requireShape(!sensitive.test(locator?.code ?? ''), privateInput);
}

function actionFrom(statement, context) {
  requireShape(ts.isExpressionStatement(statement) && ts.isAwaitExpression(statement.expression),
    'Expected an awaited page action. Capture one test without assertions, variables or control flow.');
  const { receiver, method, args } = call(statement.expression.expression);
  const page = ts.isIdentifier(receiver) && receiver.text === 'page';
  if (method === 'goto') {
    requireShape(page && args.length === 1);
    const path = route(args[0], context);
    return { method, args: [path], code: 'await page.goto(' + JSON.stringify(path) + ');', label: 'Open ' + path.split(/[?#]/)[0].slice(0, 80) };
  }
  requireShape(actions.has(method), 'Unsupported Playwright action. Capture page interactions only.');
  const keyboard = method === 'press' && ts.isPropertyAccessExpression(receiver) && !receiver.questionDotToken
    && ts.isIdentifier(receiver.expression) && receiver.expression.text === 'page' && receiver.name.text === 'keyboard';
  const locator = page || keyboard ? null : locatorFrom(receiver);
  // Preserve direct page.click(selector) semantics (including non-strict matching).
  if (page) requireShape(typeof args[0] === 'string');
  validateInput(method, page ? args.slice(1) : args, page ? { code: args[0] } : locator);
  const base = locator?.code ?? (keyboard ? 'page.keyboard' : 'page');
  const last = locator?.steps.findLast(s => selectors.has(s.method));
  const target = keyboard ? 'keyboard' : last?.args[1]?.name ?? last?.args[0] ?? args[0];
  const verb = { dblclick: 'Double-click', selectOption: 'Select option in', press: 'Press key on', hover: 'Hover over' }[method]
    ?? method[0].toUpperCase() + method.slice(1);
  return { method, args, locator, keyboard, code: 'await ' + base + render({ method, args }) + ';',
    label: verb + ' ' + target.replace(/\s+/g, ' ').slice(0, 64) };
}

export function parseFlow(source) {
  const context = {};
  return snippets(source).flatMap(block => {
    const body = testBody(statements(block));
    requireShape(body.length, 'No Playwright actions found.');
    return body.map(statement => actionFrom(statement, context));
  });
}

export function locate(page, parsedLocator) {
  return parsedLocator.steps.reduce((receiver, { method, args }) => {
    requireShape(selectors.has(method) || refinements.has(method));
    return receiver[method](...args);
  }, page);
}

export async function perform(page, action) {
  const { method, args, locator, keyboard } = action;
  requireShape(method === 'goto' || actions.has(method));
  const receiver = locator ? locate(page, locator) : keyboard ? page.keyboard : page;
  await receiver[method](...args);
}
