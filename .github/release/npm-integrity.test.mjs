// SPDX-License-Identifier: Apache-2.0
// The record step's registry read, retried through npm's lag after a publish.
//
//   node --test '.github/release/*.test.mjs'

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { DELAYS, UsageError, npmIntegrity, parseArgs } from './npm-integrity.mjs'

const INTEGRITY = 'sha512-' + 'A'.repeat(86) + '=='
const E404 = Object.assign(new Error('Command failed: npm view'), {
  stderr: 'npm error code E404\nnpm error 404 No match found for version 21.0.1\n',
})

// A view that answers from a script, one entry per call: an Error is thrown,
// a string is returned. Records each package@version asked for, and each wait.
function harness(answers) {
  const calls = []
  const slept = []
  const logged = []
  const opts = {
    view: (target) => {
      calls.push(target)
      const next = answers[calls.length - 1]
      if (next instanceof Error) throw next
      return next
    },
    sleep: async (ms) => {
      slept.push(ms)
    },
    log: (line) => logged.push(line),
  }
  return { calls, slept, logged, opts }
}

test('the backoff: 10 tries, 5 s rising to 30 s, a few minutes at most', () => {
  assert.equal(DELAYS.length + 1, 10)
  assert.equal(DELAYS[0], 5)
  assert.equal(Math.max(...DELAYS), 30)
  assert.ok(DELAYS.every((d, i) => i === 0 || d >= DELAYS[i - 1]), 'never shorter than the wait before it')
  assert.equal(DELAYS.reduce((a, b) => a + b, 0), 195)
})

test('an integrity on the first try is returned at once, without a wait', async () => {
  const h = harness([`${INTEGRITY}\n`])
  assert.equal(await npmIntegrity('@fleetless/contracts', '21.0.1', h.opts), INTEGRITY)
  assert.deepEqual(h.calls, ['@fleetless/contracts@21.0.1'])
  assert.deepEqual(h.slept, [])
  assert.deepEqual(h.logged, [])
})

test('a 404 seconds after the publish is waited out: the 21.0.0 and 21.0.1 failure', async () => {
  const h = harness([E404, E404, INTEGRITY])
  assert.equal(await npmIntegrity('@fleetless/contracts', '21.0.1', h.opts), INTEGRITY)
  assert.equal(h.calls.length, 3)
  assert.deepEqual(h.slept, [5000, 10000])
  assert.match(h.logged[0], /no dist\.integrity for @fleetless\/contracts@21\.0\.1 yet \(npm error code E404\); try 2 of 10 in 5 s/)
  assert.match(h.logged[1], /try 3 of 10 in 10 s/)
})

test('an empty answer is a miss too: npm prints nothing for a version it does not list yet', async () => {
  const h = harness(['', '\n', INTEGRITY])
  assert.equal(await npmIntegrity('@fleetless/sdk', '4.1.0', h.opts), INTEGRITY)
  assert.deepEqual(h.slept, [5000, 10000])
  assert.match(h.logged[0], /yet \(an empty answer\)/)
})

test('anything but exactly one sha512 integrity line is a miss, never dispatched', async () => {
  const h = harness([
    `npm warn config something\n${INTEGRITY}`,
    `${INTEGRITY}\n${INTEGRITY}`,
    'sha1-' + 'A'.repeat(27) + '=',
    `${INTEGRITY} trailing`,
    `\n${INTEGRITY}\n`,
  ])
  assert.equal(await npmIntegrity('@fleetless/contracts', '21.0.1', h.opts), INTEGRITY)
  assert.equal(h.calls.length, 5)
  assert.deepEqual(h.slept, [5000, 10000, 15000, 20000])
  assert.ok(h.logged.every((line) => /yet \(an answer that is not one sha512 integrity line\)/.test(line)), h.logged.join('\n'))
})

test('after the last try it gives up with nothing, and the step\'s FATAL line speaks', async () => {
  const h = harness(Array(10).fill(E404))
  assert.equal(await npmIntegrity('@fleetless/contracts', '21.0.1', h.opts), '')
  assert.equal(h.calls.length, 10)
  assert.deepEqual(h.slept, DELAYS.map((s) => s * 1000))
  assert.equal(h.logged.length, 10)
  assert.match(h.logged.at(-1), /no dist\.integrity for @fleetless\/contracts@21\.0\.1 after 10 tries \(last: npm error code E404\)/)
})

test('a name or version that is not one is refused before npm is asked', async () => {
  const h = harness([INTEGRITY])
  await assert.rejects(npmIntegrity('Fleetless Contracts', '21.0.1', h.opts), UsageError)
  await assert.rejects(npmIntegrity('@fleetless/contracts', 'latest', h.opts), UsageError)
  // Never a range: npm would resolve one to whichever version it likes.
  for (const range of ['^21.0.1', '~21.0.1', '21.x', '21', '21.0', '>=21.0.1', '21.0.1 || 21.0.2']) {
    await assert.rejects(npmIntegrity('@fleetless/contracts', range, h.opts), UsageError, range)
  }
  assert.deepEqual(h.calls, [])
})

test('parseArgs takes --package and --version, both required', () => {
  assert.deepEqual(parseArgs(['--package', '@fleetless/sdk', '--version', '4.1.0']), { package: '@fleetless/sdk', version: '4.1.0' })
  assert.deepEqual(parseArgs(['--version', '4.1.0', '--package', '@fleetless/sdk']), { package: '@fleetless/sdk', version: '4.1.0' })
  assert.throws(() => parseArgs(['--package', '@fleetless/sdk']), UsageError)
  assert.throws(() => parseArgs(['--package']), UsageError)
  assert.throws(() => parseArgs(['--tag', 'staging']), UsageError)
})

// The command line, against a fake `npm` first on PATH. The fake npm a test
// does not expect to be asked misses, and a miss would sit through the real
// backoff: the timeout makes such a regression fail in seconds, not 195 s.
function run(args, npmScript) {
  const dir = mkdtempSync(join(tmpdir(), 'npm-integrity-'))
  try {
    const npm = join(dir, 'npm')
    writeFileSync(npm, `#!/bin/sh\n${npmScript}\n`)
    chmodSync(npm, 0o755)
    return spawnSync(process.execPath, [fileURLToPath(new URL('./npm-integrity.mjs', import.meta.url)), ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` },
      timeout: 10_000,
      killSignal: 'SIGKILL',
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('the command prints what `npm view <pkg>@<version> dist.integrity` answers', () => {
  const r = run(['--package', '@fleetless/contracts', '--version', '21.0.1'],
    `[ "$1 $2 $3" = "view @fleetless/contracts@21.0.1 dist.integrity" ] && echo "${INTEGRITY}" || { echo "npm error unexpected argv: $*" >&2; exit 1; }`)
  assert.equal(r.signal, null, `killed after 10 s, so npm missed and the backoff ran: ${r.stderr}`)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, '', 'no miss: npm answered on the first try')
  assert.equal(r.stdout, `${INTEGRITY}\n`)
})

test('the command exits 2 on a usage error, and never asks npm', () => {
  const r = run(['--package', '@fleetless/contracts'], 'echo called >&2; exit 1')
  assert.equal(r.signal, null, `killed after 10 s, so npm was asked: ${r.stderr}`)
  assert.equal(r.status, 2)
  assert.match(r.stderr, /^npm-integrity: usage:/)
  assert.doesNotMatch(r.stderr, /called/)
})
