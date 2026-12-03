#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// npm's dist.integrity for one version, read for the record step of
// release.yml. That step runs seconds after the publish, and the registry
// can answer 404 for a version it is already serving: contracts 21.0.0 and
// 21.0.1 both failed there, and a second press finished each. So the read is
// retried with backoff for a few minutes at most, and then gives up quietly:
// the step's own FATAL line says what is missing.
//
// This file is not release.mjs, which every repository keeps byte for byte;
// it sits in contracts and sdk, the two components recorded by integrity.
//
//   npm-integrity.mjs --package NAME --version X.Y.Z   prints the integrity, or nothing after the last try
//
// Exit codes: 0 (with or without an integrity), 2 usage.

import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Seconds between tries: 10 tries, 195 s (3¼ minutes) of waiting at most. */
export const DELAYS = [5, 10, 15, 20, 25, 30, 30, 30, 30]

const PACKAGE = /^(@[a-z0-9-]+\/)?[a-z0-9._-]+$/
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/
const INTEGRITY = /^sha512-[A-Za-z0-9+/]+={0,2}$/

export class UsageError extends Error {}

function npmView(target) {
  return execFileSync('npm', ['view', target, 'dist.integrity'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function reason(error) {
  const text = String(error?.stderr || error?.message || error)
  return text.split('\n').find((line) => /E\d{3}|error/i.test(line))?.trim() || text.split('\n')[0].trim()
}

/**
 * Reads `npm view <pkg>@<version> dist.integrity` until it answers, waiting
 * DELAYS[i] seconds after the i-th miss. A miss is an npm error (the 404),
 * an empty answer, or anything but exactly one sha512 integrity line, so a
 * stray line on stdout is never dispatched. Returns '' when the last try
 * misses too.
 */
export async function npmIntegrity(pkg, version, {
  view = npmView,
  delays = DELAYS,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = (line) => console.error(line),
} = {}) {
  if (!PACKAGE.test(pkg)) throw new UsageError(`'${pkg}' is not an npm package name`)
  if (!VERSION.test(version)) throw new UsageError(`'${version}' is not a version`)
  const target = `${pkg}@${version}`
  const tries = delays.length + 1
  for (let i = 0; ; i++) {
    let answer = ''
    let why = 'an empty answer'
    try {
      answer = String(view(target)).trim()
      if (answer) why = 'an answer that is not one sha512 integrity line'
    } catch (error) {
      why = reason(error)
    }
    if (INTEGRITY.test(answer)) return answer
    if (i === delays.length) {
      log(`npm-integrity: no dist.integrity for ${target} after ${tries} tries (last: ${why})`)
      return ''
    }
    log(`npm-integrity: no dist.integrity for ${target} yet (${why}); try ${i + 2} of ${tries} in ${delays[i]} s`)
    await sleep(delays[i] * 1000)
  }
}

export function parseArgs(argv) {
  const flags = {}
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]
    if ((key !== '--package' && key !== '--version') || argv[i + 1] === undefined) {
      throw new UsageError('usage: npm-integrity.mjs --package NAME --version X.Y.Z')
    }
    flags[key.slice(2)] = argv[i + 1]
  }
  if (!flags.package || !flags.version) throw new UsageError('usage: npm-integrity.mjs --package NAME --version X.Y.Z')
  return flags
}

const invokedDirectly = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()
if (invokedDirectly) {
  Promise.resolve()
    .then(() => {
      const flags = parseArgs(process.argv.slice(2))
      return npmIntegrity(flags.package, flags.version)
    })
    .then(
      (integrity) => {
        if (integrity) console.log(integrity)
      },
      (error) => {
        if (error instanceof UsageError) {
          console.error(`npm-integrity: ${error.message}`)
          process.exit(2)
        }
        throw error
      },
    )
}
