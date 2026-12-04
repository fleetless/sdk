// SPDX-License-Identifier: MIT
/**
 * The ceiling: what is already over the size limits may not grow.
 *
 * ESLint refuses a new violation of the size rules; its suppressions let
 * today's stand. But a suppression is a count per file and rule, so a
 * baselined 300-line function could grow to 600 lines without changing the
 * count. This script closes that gap: every file and function over a limit
 * today is recorded in `ceiling.json` with its size, and may not get bigger.
 * It also counts review and plan codenames per file, which may not grow
 * either (comments name the issue instead).
 *
 * The numbers are ESLint's own: the script runs the repository's ESLint
 * config with `max-lines`, `max-lines-per-function` and `complexity` at 0, so
 * every file and function reports its size, and reads the limits back from
 * the same config. A function is keyed by path and by a name built from what
 * encloses it (`describe('x') > it('y')`, `Class > method`), not by line, so
 * an edit above it does not re-key it and a move can re-key it by hand.
 *
 * `ceiling.json` holds `pending`, a list of files whose decomposition is
 * planned: their growth in size is printed and does not fail, because the
 * work that has to land before the split has nowhere else to go. Codenames
 * fail there too: nothing forces a label into a file. The split takes the
 * file off the list. An optional `codenames` list adds names to the labels
 * counted.
 *
 *   node scripts/ceiling.mjs           check the tree against ceiling.json
 *   node scripts/ceiling.mjs --write   write ceiling.json from the tree
 *                                      (keeps `pending` and `codenames`)
 *
 * Repository-neutral on purpose: the same file runs in every TypeScript
 * repository; what differs lives in eslint.config.mjs and ceiling.json.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BASELINE = `${ROOT}ceiling.json`

// Wave and finding labels of reviews and plans: a W or an N and a number,
// with an optional letter. Reviewers' names come from `codenames` in
// ceiling.json: a public repository's prose guard refuses them in every file
// but its own list of them, this one included.
const LABEL = String.raw`[WN]\d+[a-e]?`

function codenamePattern(names = []) {
  const escaped = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(String.raw`\b(?:${[LABEL, ...escaped].join('|')})\b`, 'g')
}

const SIZE_RULES = ['max-lines', 'max-lines-per-function', 'complexity']
const NAME_RULE = 'ceiling/name'
const MESSAGE = {
  'max-lines': /^File has too many lines \((\d+)\)/,
  'max-lines-per-function': /^(.+) has too many lines \((\d+)\)/,
  complexity: /^(.+) has a complexity of (\d+)\./,
}
const WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'ParenthesizedExpression',
])
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

/** Where ESLint's size rules report a function: `astUtils.getFunctionHeadLoc`'s start. */
function headStart(node, sourceCode) {
  const parent = node.parent
  if (
    parent.type === 'Property' ||
    parent.type === 'MethodDefinition' ||
    parent.type === 'PropertyDefinition'
  ) {
    return parent.loc.start
  }
  if (node.type === 'ArrowFunctionExpression') {
    const arrow = sourceCode.getTokenBefore(
      node.body,
      (token) => token.type === 'Punctuator' && token.value === '=>',
    )
    return arrow.loc.start
  }
  return node.loc.start
}

function text(node, sourceCode) {
  return sourceCode.getText(node).replace(/\s+/g, ' ')
}

function keyName(property, sourceCode) {
  const { key } = property
  const name = property.computed
    ? `[${text(key, sourceCode)}]`
    : key.type === 'PrivateIdentifier'
      ? `#${key.name}`
      : key.type === 'Identifier'
        ? key.name
        : String(key.value)
  return property.kind === 'get' || property.kind === 'set' ? `${property.kind} ${name}` : name
}

/** A callee without its arguments: `z.object().superRefine`, `describe.each`. */
function calleeLabel(callee) {
  if (callee.type === 'Identifier') return callee.name
  if (callee.type === 'ThisExpression') return 'this'
  if (callee.type === 'CallExpression') return `${calleeLabel(callee.callee)}()`
  if (callee.type === 'MemberExpression' && !callee.computed) {
    return `${calleeLabel(callee.object)}.${callee.property.name}`
  }
  return '…'
}

/**
 * `describe("the route")`: the callee, and the first argument when it says
 * which call this is (a string, a template, a name).
 */
function callLabel(call, sourceCode) {
  const first = call.arguments[0]
  let label = ''
  if (first?.type === 'Literal' && typeof first.value === 'string') {
    label = JSON.stringify(first.value)
  } else if (['TemplateLiteral', 'Identifier', 'MemberExpression'].includes(first?.type)) {
    const source = text(first, sourceCode)
    label = source.length <= 60 ? source : `${source.slice(0, 59)}…`
  }
  return `${calleeLabel(call.callee)}(${label})`
}

function outer(node) {
  let parent = node.parent
  while (parent && WRAPPERS.has(parent.type)) parent = parent.parent
  return parent
}

/** A function's own name, and the node its enclosing names are read above. */
function ownName(node, sourceCode) {
  const parent = outer(node)
  if (node.id) return { name: node.id.name, anchor: node }
  switch (parent?.type) {
    case 'VariableDeclarator':
      return { name: text(parent.id, sourceCode), anchor: parent }
    case 'Property':
    case 'MethodDefinition':
    case 'PropertyDefinition':
      return { name: keyName(parent, sourceCode), anchor: parent }
    case 'AssignmentExpression':
      return { name: text(parent.left, sourceCode), anchor: parent }
    case 'CallExpression':
    case 'NewExpression':
      if (parent.callee !== node) return { name: callLabel(parent, sourceCode), anchor: parent }
      return { name: '<iife>', anchor: parent }
    case 'ExportDefaultDeclaration':
      return { name: 'default', anchor: parent }
    default:
      return { name: '<anonymous>', anchor: node }
  }
}

/** The names that enclose a function, outermost first, joined by ` > `. */
function qualifiedName(node, sourceCode) {
  const own = ownName(node, sourceCode)
  const names = [own.name]
  let from = own.anchor
  for (let at = from.parent; at; from = at, at = at.parent) {
    if (FUNCTIONS.has(at.type)) {
      const enclosing = ownName(at, sourceCode)
      names.unshift(enclosing.name)
      at = enclosing.anchor
    } else if (at.type === 'VariableDeclarator') {
      names.unshift(text(at.id, sourceCode))
    } else if (at.type === 'Property' || at.type === 'PropertyDefinition') {
      names.unshift(keyName(at, sourceCode))
    } else if (at.type === 'ClassDeclaration' || at.type === 'ClassExpression') {
      if (at.id) names.unshift(at.id.name)
    } else if (
      (at.type === 'CallExpression' || at.type === 'NewExpression') &&
      at.arguments.includes(from)
    ) {
      names.unshift(callLabel(at, sourceCode))
    }
  }
  return names.join(' > ')
}

/** Reports each function's qualified name where the size rules report the function. */
const nameRule = {
  meta: { type: 'suggestion', schema: [] },
  create(context) {
    const visit = (node) =>
      context.report({
        loc: headStart(node, context.sourceCode),
        message: qualifiedName(node, context.sourceCode),
      })
    return { FunctionDeclaration: visit, FunctionExpression: visit, ArrowFunctionExpression: visit }
  },
}

/** A size rule's limit for a file, from the repository's config; `Infinity` when it is off. */
function limitOf(config, rule) {
  const entry = config.rules?.[rule]
  if (!entry) return Infinity
  const [severity, option] = Array.isArray(entry) ? entry : [entry]
  if (severity === 0 || severity === 'off') return Infinity
  if (typeof option === 'number') return option
  return option?.max ?? option?.maximum ?? Infinity
}

/** The ESLint run that reports every file's and every function's size, and their names. */
function sizesLinter() {
  return new ESLint({
    cwd: ROOT,
    allowInlineConfig: false,
    ruleFilter: ({ ruleId }) => ruleId === NAME_RULE || SIZE_RULES.includes(ruleId),
    overrideConfig: [
      // Sizes need no types: skip building the type-aware program.
      { languageOptions: { parserOptions: { projectService: false, project: false } } },
      {
        plugins: { ceiling: { rules: { name: nameRule } } },
        rules: {
          [NAME_RULE]: 'warn',
          'max-lines': ['warn', { max: 0 }],
          'max-lines-per-function': ['warn', { max: 0 }],
          complexity: ['warn', { max: 0 }],
        },
      },
    ],
  })
}

const byPosition = (a, b) => a.line - b.line || a.column - b.column

/** One result's functions, in source order: `{ name, lines, complexity }`. */
function functionSizes(messages) {
  const names = new Map()
  for (const message of messages) {
    if (message.ruleId === NAME_RULE) names.set(`${message.line}:${message.column}`, message.message)
  }
  const sizes = new Map()
  for (const message of messages) {
    const match = MESSAGE[message.ruleId]?.exec(message.message)
    if (!match || message.ruleId === 'max-lines') continue
    const at = `${message.line}:${message.column}`
    if (!sizes.has(at)) {
      // A class field initializer or static block has no function to name:
      // ESLint's own wording stands in.
      const name = names.get(at) ?? match[1]
      sizes.set(at, { name, line: message.line, column: message.column, lines: 0, complexity: 0 })
    }
    sizes.get(at)[message.ruleId === 'complexity' ? 'complexity' : 'lines'] = Number(match[2])
  }
  return [...sizes.values()].sort(byPosition)
}

/** The functions over a limit, keyed by name; the same name twice gets `#2`, `#3`. */
function functionsOver(messages, limit) {
  const over = {}
  const seen = new Map()
  for (const { name, lines, complexity } of functionSizes(messages)) {
    const count = (seen.get(name) ?? 0) + 1
    seen.set(name, count)
    const entry = {}
    if (lines > limit['max-lines-per-function']) entry.lines = lines
    if (complexity > limit.complexity) entry.complexity = complexity
    if (Object.keys(entry).length > 0) over[count === 1 ? name : `${name} #${count}`] = entry
  }
  return over
}

/** The file's own entry: its lines when over the limit, its codenames when any. */
function fileOver(result, limit, codenames) {
  const over = {}
  const lines = result.messages.find((message) => message.ruleId === 'max-lines')
  const count = lines ? Number(MESSAGE['max-lines'].exec(lines.message)[1]) : 0
  if (count > limit['max-lines']) over.lines = count
  const found = readFileSync(result.filePath, 'utf8').match(codenames)?.length ?? 0
  if (found > 0) over.codenames = found
  return over
}

async function measure(codenames) {
  const configs = new ESLint({ cwd: ROOT })
  const files = {}
  const functions = {}
  for (const result of await sizesLinter().lintFiles(['.'])) {
    const path = relative(ROOT, result.filePath).split(sep).join('/')
    const fatal = result.messages.find((message) => message.fatal)
    if (fatal) throw new Error(`${path}: ${fatal.message}`)
    const config = await configs.calculateConfigForFile(result.filePath)
    const limit = Object.fromEntries(SIZE_RULES.map((rule) => [rule, limitOf(config, rule)]))
    const file = fileOver(result, limit, codenames)
    if (Object.keys(file).length > 0) files[path] = file
    const fns = functionsOver(result.messages, limit)
    if (Object.keys(fns).length > 0) functions[path] = fns
  }
  return { files, functions }
}

function sortedObject(object, value = (v) => v) {
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, value(object[key])]),
  )
}

/** What grew in one entry: a metric over the limit with no ceiling, or over its ceiling. */
function growth(now, was, label) {
  const lines = []
  for (const [metric, value] of Object.entries(now)) {
    if (metric === 'codenames') {
      if (value > (was.codenames ?? 0)) {
        lines.push(`${label}codenames ${value}, ceiling ${was.codenames ?? 0}; name the issue instead`)
      }
    } else if (was[metric] === undefined) {
      lines.push(`${label}${metric} ${value}, over the limit, and not in ceiling.json`)
    } else if (value > was[metric]) {
      lines.push(`${label}${metric} ${value}, ceiling ${was[metric]}`)
    }
  }
  return lines
}

function compare(current, baseline) {
  const pending = new Set(Object.keys(baseline.pending ?? {}))
  const failures = []
  const printed = []
  const report = (path, lines) =>
    (pending.has(path) ? printed : failures).push(...lines.map((line) => `${path}: ${line}`))
  for (const [path, { codenames, ...size }] of Object.entries(current.files)) {
    const was = baseline.files?.[path] ?? {}
    report(path, growth(size, was, ''))
    // The pending list excuses size only.
    failures.push(...growth({ codenames }, was, '').map((line) => `${path}: ${line}`))
  }
  for (const [path, fns] of Object.entries(current.functions)) {
    for (const [name, now] of Object.entries(fns)) {
      report(path, growth(now, baseline.functions?.[path]?.[name] ?? {}, `${name}: `))
    }
  }
  return { failures, printed }
}

function readBaseline() {
  try {
    return JSON.parse(readFileSync(BASELINE, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

const stored = readBaseline()
const current = await measure(codenamePattern(stored.codenames))
if (process.argv.includes('--write')) {
  const baseline = {
    pending: stored.pending ?? {},
    ...(stored.codenames ? { codenames: stored.codenames } : {}),
    files: sortedObject(current.files),
    functions: sortedObject(current.functions, (fns) => sortedObject(fns)),
  }
  writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`)
  const count = Object.values(baseline.functions).reduce((n, fns) => n + Object.keys(fns).length, 0)
  console.log(`ceiling.json: ${Object.keys(baseline.files).length} files, ${count} functions`)
} else {
  const { failures, printed } = compare(current, stored)
  for (const line of printed) console.log(`pending, not failed: ${line}`)
  for (const line of failures) console.error(`over the ceiling: ${line}`)
  if (failures.length > 0) {
    console.error(
      `${failures.length} over the ceiling. Split the code; a move re-keys its entries in ceiling.json.`,
    )
    process.exit(1)
  }
  console.log('ceiling: nothing grew')
}
