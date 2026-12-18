# Changelog

All notable changes to `@fleetless/sdk`. The format follows Keep a Changelog; the versions follow semver. A pull request that changes what a consumer sees adds its entry under `## [Unreleased]`; the release renames that heading to the version.

## [Unreleased]

### Changed

- Built against `@fleetless/contracts` 24.4.0. `FleetlessErrorCode` suggests ten more codes, the ones a self-hosted installation answers: `passkey_required`, `proof_required`, `last_admin`, `passkey_assertion_required`, `passkey_reset_required`, `license_refused`, `setup_required`, `setup_expired`, `mail_not_configured` and `telemetry_day_out_of_range`. None is gone, and any other string still type-checks, so no code breaks.
- The built package is about half its size: `dist/index.js` went from 1,066 kB to 536 kB, `dist/index.cjs` from 1,095 kB to 554 kB. Contracts 24.4.0 says it has no side effects, so the bundler leaves out the parts the SDK does not use, the contracts' billing fixtures among them. No export changes with it.

## [6.0.0] — 2026-12-15

### Changed

- Built against `@fleetless/contracts` 22.4.0 (fleetless/fleetless#1487). **Breaking for TypeScript:** `job.result_omitted` has a second reason, `not_kept`, and the `Job` and `JobRun` types carry it as a union on `reason`. A bridge that restarted after a goal ended, and then found the action server no longer had the goal or could not ask it, reports the end it saw with `result: null` and `result_omitted: { reason: 'not_kept' }`, with no `bytes` or `limit_bytes`. Code that reads the sizes without checking `reason` stops compiling (`TS2339: Property 'bytes' does not exist on type '{ reason: "not_kept"; }'`); check `reason` first:

  ```ts
  if (job.result_omitted?.reason === 'too_large') {
    console.log(job.result_omitted.bytes, job.result_omitted.limit_bytes)
  }
  ```

  At runtime nothing changes: the SDK does not validate jobs, so an older SDK passes `not_kept` through as it arrives.
- `FleetlessErrorCode` suggests the codes contracts 22.4 knows: `invalid_cursor`, `deploy_token_limit_reached`, `deploy_token_name_taken`, `payload_too_large`, `cloud_unreachable`, `legal_acceptance_required` and `robots_above_plan_max` are new, and `billing_documents_unavailable` is gone. Any other string still type-checks, so no code breaks; only the editor's suggestions change.
- **zod 4.6.7** (fleetless/fleetless#1386). Dependency update: the package requires zod `^4.6.7`. **Breaking:** four of the error-detail schemas the SDK exports are strict objects, `recordReferencedDetails`, `recordChangedDetails`, `referenceInvalidDetails` and `requiredMissingDetails`, and they now refuse an own `__proto__` key in their input (`unrecognized_keys`), where zod 4.4 dropped it. `JSON.parse` makes such a key out of `{"__proto__": …}`. Nothing else changes: the other error-detail schemas and the sign-in checks accept and refuse the same values as before.

## [5.3.0] — 2026-11-29

### Added

- **`CameraLiveSession.onEnded(handler)`: why a live session ended** (fleetless/fleetless#1126). The handler is called once with `{ reason, detail, refusal }` when the cloud ends this session; it returns the function that stops listening. `reason: 'start_refused'` means the robot refused to start the camera's live video (a weak link, a source that refuses the credentials or cannot be reached), so the `Room` would never get a track; `detail` is a sentence safe to show, `refusal` the class (`low_bandwidth`, `source_auth`, `source_unreachable`, `not_startable`, `unknown`). An ending that arrived before `onEnded` was called is delivered at once.
  - `cameras.live()` now opens the client's realtime channel and waits for it (at most 5 s) before it takes the hold, so an ending that comes at once is not missed. If the channel cannot come up, `live()` still returns the session and `onEnded` stays silent. The open channel counts as one of the org's realtime connections and keeps a Node process alive: a script that calls `live()` ends with `client.close()`.
  - New exports: the type `CameraLiveEnded`, the types `LiveSessionEndReason`, `LiveStartRefusal` and `CameraOfflineDetails`, and the runtime `cameraOfflineDetails` and `LIVE_START_REFUSALS`: a `409 camera_offline` from `live()` carries `details.refusal`, and its message is the cloud's sentence, never the robot's words.

### Changed

- Built against `@fleetless/contracts` 19.3.0. Its major, 19.0.0, changed only the billing wire (`method` on a payment-method change, `pays_invoice` on its options), which the SDK neither sends nor exports; nothing here changes for a caller.

## [5.2.1] — 2026-11-26

### Changed

- Built against `@fleetless/contracts` 18.2.0. A job's result can now be omitted: the robot sends no frame over 1.5 MiB, so a larger result arrives as `result: null` with `job.result_omitted` (`reason: 'too_large'`, `bytes`, `limit_bytes`), and the job keeps its state (fleetless/fleetless#1222). `services.call` resolves such a response as `null`. The `Job` and `JobRun` types carry the field; no new API.

## [5.2.0] — 2026-11-26

### Added

- **MCP clients by Client ID Metadata Document** (fleetless/fleetless#1218). `ClientMcpInteraction`, what `auth.mcpInteraction()` resolves, carries `client_id_host` (the domain the client's metadata document was fetched from, `null` for a self-registered client), `redirect_uri_host` and `redirect_uri_loopback`: a consent screen shows the domain and where the answer goes beside the unverified name, and warns when the answer goes to the person's own computer. `McpConsentGrant`, what `auth.listMcpGrants()` resolves, carries `client_id_host`. A grant's `client_id` may be the document's HTTPS URL; `auth.revokeMcpGrant()` encodes it as one path segment, as it encodes every id.

### Changed

- Built against `@fleetless/contracts` 18.1.0.

## [5.1.0] — 2026-11-06

### Added

- **`client.collections`: an app's own data, over REST and realtime.** A developer defines collections (typed fields, a binding to robots, and which roles may read, create, update and delete) in the console; the app reads and writes their records as the signed-in user or with a server key.
  - REST: `definitions()` (resolves `{ version, collections }`: the readable collections with their fields and what the caller may do, and the schema version they belong to, `null` before anything was published), `list(collection, options)` (search, filter, sort, `limit`, `cursor`, `count`, `expand`, `robot`, `deleted`; resolves `{ records, nextCursor, total? }`), `get` by id or by `{ robot }` for a `one_per_robot` collection, `create`, `update` (with `expectedRevision`), `delete` and `history` (resolves `{ revisions, nextBeforeSeq, purged }`).
  - Realtime: `subscribe(collection, { robot?, filter?, onError?, onSchemaPublished?, onReady? }, onEvent)` follows a collection's records over the client's channel, subscribes again after every reconnect and returns the function that ends it. There is no first snapshot. `onReady` is called each time the cloud confirms the subscription (`collection_subscribed`): the first time, and again on every new connection once the subscription was sent again. It is the place to `list`: every change after the confirmation reaches `onEvent`, so none falls between the list and the events, and the same code refreshes what the app holds after a reconnect, because changes made while the connection was down are not replayed. It needs a cloud that sends the confirmation.
  - A subscription whose frame, with its filter, is larger than the 16,384 bytes the cloud takes on its realtime socket is refused with `invalid_option` before anything is sent: the cloud would close the connection for it, and again after every reconnect, taking the client's other subscriptions with it. `subscribe` throws; narrow the filter or follow the collection by `robot`.
  - Filters: a `filter` of `list` or `subscribe` is plain JSON, and the SDK copies it as JSON, so a reactive proxy (a Vue `reactive`, a Svelte `$state`, a MobX observable) is fine. A value JSON cannot hold (a BigInt, a function, a number that is not finite, a cycle) is refused with `invalid_option` before anything is sent: `list` rejects, `subscribe` throws.
  - New exports: the types `CollectionsApi`, `CollectionListOptions`, `CollectionPage`, `CollectionHistoryOptions`, `CollectionHistoryPage`, `CollectionRecord`, `CollectionRevision`, `CollectionDefinition`, `CollectionDefinitions`, `CollectionEvent`, `CollectionSubscribeOptions`, `CollectionField`, `CollectionBinding` and `CollectionActor`, and the `error.details` schemas of the refusals specific to records, with their types: `recordChangedDetails`, `recordReferencedDetails`, `referenceInvalidDetails` and `requiredMissingDetails`.

### Changed

- Built against `@fleetless/contracts` 15.0.0.

### Fixed

- **An id, slug or key of `.` or `..` is refused instead of climbing out of its route.** `encodeURIComponent` leaves a value that is only dots alone, and the URL parser `fetch` runs resolves `..` (and `%2E%2E`) as a dot-segment, so `client.collections.get('..', id)` reached a different route with the caller's credentials. Every call that puts an id, slug or key into a path now rejects with `invalid_option` before a request is built. Values that merely contain dots (`a.b`, `...`) are unchanged.

### Removed

- Nothing in this SDK's API. `robot_details` is no longer a built-in datapoint, and the platform has no route to set it: a robot's description is data an app keeps in its own collections now. Reading or subscribing to that slug is refused like any other slug the robot does not expose, with `unknown_datapoint`, and the SDK relays it as it does every code.

### Compatibility

- `FleetlessErrorCode` gains `collection_not_found`, `collection_removed`, `record_changed`, `record_referenced`, `reference_invalid`, `required_missing` and `robot_not_attached` through `ErrorCode`. An exhaustive `switch` over `ErrorCode` gains the cases.

## [5.0.0] — 2026-11-06

### Changed

- **Breaking: `ClientIdentity.role_id` is replaced by `role: { key, name } | null`.** It is what `auth.me()` resolves and what the realtime channel holds after authentication. `key` is the organization role's key, the one `fleetless.yaml` and the organization's role list write; `name` is its display name. `role` is `null` where there is no role to name: for a developer, for a server key, and for an app user whose role has since been deleted, who can still sign in and reaches nothing. Code that read `role_id` reads `role?.key` now.
- **Breaking: the datasheet's capabilities say `job_history` where they said `action_history`,** without an alias. `robots.describe()` resolves `capabilities: { job_history, assets }`; `job_history` is what `jobs.history()` needs, and a `capability_required` refusal names it. The doc comments say which roles hold a capability: the robot's `access` section, otherwise the organization's defaults, less what the app locks.
- **Breaking: `FleetlessErrorCode` loses `role_name_taken`, `role_in_use` and `last_role` and gains `role_cycle`, `role_key_taken` and `confirmation_required`** through `ErrorCode`. The six belong to the role management of the console; only `capability_required` reaches an app through this SDK. An exhaustive `switch` over `ErrorCode` changes its cases.
- Built against `@fleetless/contracts` 14.0.0.

### Fixed

- **A short outage on the cloud's side no longer ends the realtime channel.** An `auth_error` of `internal_error` (the cloud could not check the credential) used to end the channel for good and was reported to every subscription through `onError`. It is now retried with backoff like a dropped connection, as is a close with code 1011 (the cloud could not re-check the connection's rights and asks for a new authentication). The wait grows from one failed attempt to the next and a retry never comes at once.
- **A connection the cloud ends with close code 4003 stops and says so.** The code means the credential behind an authenticated connection is no longer valid: the account was removed or blocked, the key was rotated, the session was ended. The channel used to reconnect with that credential first and end only when the cloud refused it. It now reports `token_revoked` to the subscriptions' `onError` at once and does not reconnect; the next `subscribe` or command opens a new connection with whatever credential the client holds by then. A command already sent when the connection ends fails with `command_outcome_unknown`, not `token_revoked`: its reply is lost with the connection and it may or may not have run, so read the job by slug (for example `actions.subscribe`) rather than retrying. A command still waiting for the connection to authenticate was never sent and fails with the authentication error itself.

### Also from contracts 12.0.0 to 14.0.0

4.6.1 was built against `@fleetless/contracts` 12.0.0; the jump also brought the changes of the 12.1 and 13.x releases. For code using this SDK:

- **`AssetSyncStatus`**, as `assets.syncStatus()` resolves it, gains an optional `file_limit` on a `refused` failure: the per-file limit that was exceeded and the file's size where known. It is exclusive with the store-full `details`; the failure kinds are unchanged.
- **`FleetlessErrorCode` gains `legal_offer_unavailable`** through `ErrorCode`. It refuses an organization's Terms offer in the console; an app user's session or a server key does not receive it.
- Doc comments of the datapoint, camera and invoke responses say what a role "may read" or "may use" where they said it "grants". No shape changed.

Nothing else this SDK re-exports or parses at runtime changed.

### Compatibility

- Against a cloud older than this release, `identity.role` and `capabilities.job_history` read `undefined`, and the old `role_id` and `action_history` are no longer typed.

## [4.6.1] — 2026-11-03

### Fixed

- **`auth.signInMethods()` checks `twoFactor` instead of passing the wire value through.** A cloud that predates the policy field sends none, and a value outside `off | optional | required` was handed on unchecked under a type that promised one of the three. Both now come back as `twoFactor: null`, and the type is `'off' | 'optional' | 'required' | null`; the SDK never substitutes a default. Treat `null` as a failed policy read — offer no two-factor action and let the person retry, never read it as `'off'`; the cloud still enforces its own policy at sign-in. `password` and `emailCode` are mapped as before, so a login screen keeps working against an older cloud, and `listProviders()` is unchanged. Code that assigns `twoFactor` to the three-value union now has to handle `null`.

### Also in 4.6.0

4.6.0 moved the bundled `@fleetless/contracts` from 6.2.0 to 12.0.0 and named only `twoFactor`. For code using this SDK, the jump also brought:

- **`FleetlessErrorCode` gains eight codes through `ErrorCode`:** `operator_verified_stopped`, `job_state_conflict`, `billing_unavailable`, `payment_provider_unavailable`, `history_migrating`, `billing_documents_unavailable`, `support_read_only` and `support_forbidden`. Only `operator_verified_stopped` reaches an app through this SDK: it is the `error.code` of a final `lost` job that an org Owner released after verifying that the robot is physically stopped. The other seven refuse org billing, slug renames, held-job recovery and console support sessions; an app user's session or a server key does not receive them. An exhaustive `switch` over `ErrorCode` gains the cases.
- **`ClientRobotListItem.bridge_state`**, as `robots.list()` resolves it, gains an optional, nullable `health_reason`; its one value, `'job_query_unanswered'`, means the cloud saw the bridge leave a job query unanswered. Older clouds omit it.
- **`job_lost` is defined more precisely:** a final `lost` job whose terminal goal result could not be recovered within the bounded wait, or a loss with no more specific cause; `error.message` says which. `action_server_lost` and `job_unknown_to_bridge` keep their meaning. No code or shape changed.
- Doc comments name the MCP actions `robots.list` and `robots.describe` instead of the former tool names. No shape changed.

Nothing else this SDK re-exports or parses at runtime changed.

## [4.6.0] — 2026-11-03

### Added

- `auth.signInMethods()` now returns required `twoFactor: 'off' | 'optional' | 'required'` beside `password` and `emailCode`. It reads the app policy from the public providers response; `listProviders()` still returns provider buttons only. Built against `@fleetless/contracts` 12.0.0.

## [4.5.0] — 2026-10-09

### Changed

- **Final releases publish under the npm dist-tag `staging`;** `latest` moves
  when the release is promoted to production, and never backwards. `npm i
  @fleetless/sdk` therefore installs what runs in production. A release that
  is still being tested is installable by its version number or as
  `@fleetless/sdk@staging`. Pre-releases stay under `next`. app-starter is
  asked to pin the new version on promotion, not on release. No wire shape
  changes.

## [4.4.0] — 2026-10-04

### Added

- **`oidcErrorFromCallback` recognises `plan_limit`**: a federated sign-in refused because the org's plan has no room for another app user. Before, the cloud sent `quota_exceeded` for it; that code now means only the `max_end_users` protection ceiling. Built against `@fleetless/contracts` 6.2.0.

### Compatibility

- An app on an SDK older than this release reads `?error=plan_limit` as `unexpected_response` and shows its generic error instead of the limit message. It happens only at the plan's app-user limit through OIDC.

## [4.3.0] — 2026-10-02

### Added

- **`client.auth.requestLoginCode(email)` / `verifyLoginCode(email, code)`** — the password-free sign-in: a six-digit code mailed to `email`, valid ten minutes, spent against `verifyLoginCode` for a `SignInResult` exactly like `login`. `requestLoginCode` resolves on the policy-allowed `202` whether or not the address names an account, same enumeration discipline as `register`/`resendVerification`/`requestPasswordReset`.
- **`client.auth.verifyTwoFactor({ challenge, code?, recoveryCode? })`** — answers the second-factor challenge a sign-in step can now return (see `SignInResult` below); saves the session unconditionally and resolves `void`.
- **`client.auth.beginTwoFactorSetup(input?)` / `confirmTwoFactorSetup(input)`** — sets a TOTP authenticator up, either mid sign-in (pass the `challenge` a `two_factor_setup_required` result carried) or from the app's own account settings (no `challenge`, the current session is the credential). `confirmTwoFactorSetup` resolves the ten one-time recovery codes.
- **`client.auth.disableTwoFactor(code)`** — turns the signed-in app user's authenticator off; a current code proves the person still holds it before it and every recovery code are removed.
- **`client.auth.signInMethods()`** — which credential-based sign-in methods (`password`, `emailCode`) the app has on, for drawing the right fields on your own login screen; the federated buttons stay `listProviders()`'s own answer. Public and unauthenticated, same route as `listProviders()`.

### Changed

- **`login`, `verifyEmail`, `confirmPasswordReset` and `acceptInvitation` now resolve a `SignInResult`** (`{ status: 'signed_in' }` or a two-factor challenge: `{ status: 'two_factor_required' | 'two_factor_setup_required', challenge }`), not `void`. An app without two-factor on at all always sees `signed_in`, and code that ignored the previous `void` still compiles — but a caller that wants to *handle* a second factor now has to look at `status` rather than assuming the session was always stored. The session is saved only for `signed_in`; for either challenge status nothing is stored yet, and `me()` called in that window rejects the SDK's own `no_session`, client-side, before any request.
- **`register`'s and `acceptInvitation`'s `password` is now optional** (`password?: string`) — an app whose `sign_in_methods` is email-code only has no password to set, and the key is genuinely omitted from the wire body, not sent as `password: undefined`.

## [4.2.0] — 2026-09-30

Built against `@fleetless/contracts` 5.1.0.

### Added

- **`cancelRejectedDetails`, `CANCEL_RETURN_CODES`, `CancelRejectedDetails` and `CancelReturnCode`** are re-exported, so a caller reads a `cancel_rejected` refusal without depending on `@fleetless/contracts`: `cancelRejectedDetails.parse(error.details).goals`, each goal's `return_code` compared against `CANCEL_RETURN_CODES` (`none`, `rejected`, `unknown_goal_id`, `goal_terminated`), or `null` when that goal's server did not answer.

### Fixed

- **`JobOrigin` carries its description in the published types.** It was re-exported as a statement whose JSDoc the bundle dropped, so an editor showed it undescribed; it is now declared as an alias, the way `McpExposure` is.

## [4.1.0] — 2026-09-30

Built against `@fleetless/contracts` 5.0.0. Two changes to `Job` a consumer's code sees, so the next release is a major.

### Added

- **`JobOrigin`** is re-exported: the type of `Job.origin`.

### Changed

- **`Job.origin` is required**: `fleetless` for a job the cloud minted from an invocation, `external` for a goal the bridge found running on a published action without having sent it — started by anything else on the robot's ROS graph, or its own goal after the bridge lost the mapping. An external job has no parameters and no starter, and never appears in `jobs.history`. A hand-built `Job` (a test fixture, a mock) now needs the field.
- **`actions.cancel` is answered by the robot's action server.** It resolves once the server accepted the cancel, with the job usually still `running` — the end arrives as the job's own update. It rejects `cancel_rejected` when the server refused (`ERROR_REJECTED`), with `error.details.goals` listing each goal the cancel reached as `{ job_id, goal_id, return_code }` (`0`–`3`, or `null` when that goal's server did not answer); `bridge_timeout` when the bridge did not answer in time; and with the bridge's own code (e.g. `action_server_lost`) when it could not ask at all. Code that treated a resolved cancel as a stopped goal, or every rejection as "nothing was cancelled", needs to read these apart. Cancelling an `unknown` job cancels every `external` goal on its action.
- **`JobState` gains `unknown`**: the cloud cannot currently say whether the job is still running — the robot went offline, or its bridge did not report in time. Not terminal: only the robot's bridge moves the job on, to `running` or to how it ended. `lost` is now final. An exhaustive `switch` over `JobState` needs the new case; `services.call` keeps waiting through `unknown`, and `jobs.history` takes `state: 'unknown'`.

## [4.0.0] — 2026-09-22

### Added

- **`createClient({ credentials })`** — hand the client a bearer it does not own. `CredentialSource` is two methods: `token()` answers the current raw bearer or `null`, and `handleExpired()` says whether a `token_expired` is worth retrying. Mutually exclusive with `tokenStore` and `serverKey`, and `auth.login`/`auth.logout` refuse on it for the reason they refuse on a server key: there is no session here to start or end. For an embedder that already holds a session and refreshes it itself — without this it had to impersonate a token store, and a cloud-side `token_expired` arriving while its own clock still read live posted one empty refresh.

### Changed

- **`BridgeState` gains `low_bandwidth`** (bridge protocol 3): whether the robot's bridge is in its low-bandwidth mode. Required, not optional.
- **`AssetListResponse` gains `store` (`bytes`, `used_bytes`) and `joint_state_slug`.**
- **`AssetListResponse.active_sync.failed[].details` changed shape**: `{ limit_bytes, size_bytes }` is now `{ store_bytes, used_bytes, size_bytes }`.

### Removed

- **`AssetKind` `other` and the asset failure kind `too_large`.** A robot has one gigabyte of asset storage; there is no per-file limit. This is a major.

## [3.1.1] — 2026-09-17

### Fixed

- Every field of `JobHistoryOptions` carries its description, and `McpExposure` and `McpCapabilities` are documented aliases rather than bare re-exports, so the generated reference describes them. No behaviour changes.

## [3.1.0] — 2026-09-17

### Added

- **`client.robots`** — `list()` answers the robots the caller reaches, with bridge state and published version; `describe(robotId)` answers the datasheet: every granted datapoint, action, service, publisher and camera with unit, decimals and parameter JSON Schema, plus the `action_history` and `assets` capabilities. The same rows and the same sheet the MCP tools `robots_list` and `robot_describe` answer, from the same server code. Needs a cloud that serves contracts 1.1.0.
- **`client.jobs.history(robotId, options?)`** — the run history the reference described since 3.0.0 and the package never shipped. Filters `slug`, `state`, `kind`, `limit`, `beforeSeq`, `fromMs`, `toMs`; page until `next_cursor` is `null`.

### Changed

- Re-pinned to `@fleetless/contracts` 1.1.0. `ClientRobotListItem`, `McpRobotDatasheet`, `McpExposure`, `McpCapabilities`, `JobRun` and `JobRunListResponse` are re-exported.

## [3.0.3] — 2026-09-16

- Published from GitHub Actions by npm trusted publishing: no publish token exists anywhere, and every version from this one on carries a provenance attestation linking it to the commit and the run that built it. `npm audit signatures` checks it.

- **The README is a lobby now, not the reference.** What Fleetless is, what this package does, one snippet, and links into docs.fleetless.dev; the seven walkthroughs it carried are the SDK reference's job. The four doc comments and the one runtime error message that sent a developer to a README section point at the SDK reference instead, and the test that resolved those pointers now refuses any new one.
- `RELEASING.md` no longer ships in the package; the published `CONTRIBUTING.md` points at it without a link.
- The prose guard treats a path into the company-site repository the way it treats every other sibling repository's path.

## [3.0.2] — 2026-09-07

No API change, and one documentation example that now compiles. The guard
that was supposed to prove 3.0.1 clean was **green over four internal
references still inside the published bundle**, so it was rebuilt around the
question rather than around three directory names.

### Fixed

- **Four internal references in the published 3.0.1 bundle**, which the guard
  could not see: an internal decision label in `dist/index.js` and
  `dist/index.cjs`, and a sentence in both about how a defect class had been
  found. Measured against the registry rather than against this tree — 3.0.1
  scores 4, 3.0.2 scores 0, and 3.0.0 scores 423.
- **The README's error-handling example did not compile.** `details` is
  `unknown` on `FleetlessError`, deliberately, and the block read fields off
  it directly — two `TS2339`s in a TypeScript SDK's own README, in the block a
  reader copies first. It now narrows before reading, and it is opted in to
  the documentation type check so it cannot drift again.
- **`Node 20 or newer` was listed as a runtime for the whole SDK.** Node 20
  has no global `WebSocket` — it is behind a flag there — so anything realtime
  fails on it with the SDK's own `no_websocket`. The README names Node 22, and
  says what to pass on Node 20 instead.
- **Everything published pointed at a public repository that does not exist
  yet.** `repository`, `bugs.url`, the README, `CONTRIBUTING.md` and
  `RELEASING.md` all named it, and its four relative links resolved to 404s on
  the npm page. They point at the maintainer address until the repository is
  opened.
- **`CONTRIBUTING.md` linked `RELEASING.md`, which the tarball did not
  carry.** `RELEASING.md` ships now, and every relative link in every shipped
  document is checked against the tarball's own entries.
- **Each published file declares exactly one licence.** The bundler inlines
  `@fleetless/contracts`, which is Apache-2.0, and the declaration files
  carried six of its SPDX identifiers below this package's MIT one. A licence
  scan over `node_modules` reported Apache obligations for a package that
  ships no Apache text. The inherited identifiers are stripped at build time.
- **A CI comment sent whoever was reading a red publish job to a README
  section that does not exist**, and `RELEASING.md` told a maintainer the
  suite runs against a fake `fetch` — which `CONTRIBUTING.md` devotes a
  section to denying, and which is untrue of three of the nineteen suites.

### Changed

- **The guard scans what becomes public, computed rather than named.** The
  union of what `npm pack` reports, what `git ls-files` reports and a walk of
  every directory in `files`. Ten tracked files were outside the previous
  shape, two of them published bytes; one of those two had already carried an
  internal host to the registry inside `devDependencies`.
- **Only the German scan strips anything**, and only URLs and single-token
  code spans. Stripping links and backticks before every class made the six
  shipped documents blind to an internal hostname inside a markdown link.
- **Eighteen detectors, each carrying its own two fixtures**, with a floor
  over the count. Seven of the previous fifteen had no fixture proving they
  could fire, and two could be deleted with the whole suite green.
- **The tarball guard asserts absence as well as presence**: nothing outside
  `files`, no sourcemaps, no source. It reads every dependency section rather
  than the runtime one alone, and runs the marker detectors over the packed
  manifest.

### Added

- **`test/readme-pointers.test.ts`**: every pointer from the code into the
  README resolves to a heading that is there. That was the defect 3.0.1 fixed
  and left unguarded, one of them inside a runtime error message.
- **`scripts/verify-commit-messages.mjs`**, wired into the verify job. A
  commit message is public the moment it is pushed.

## [3.0.1] — 2026-09-07

No API change. This release exists because **3.0.0 published internal material
to the registry**, and the only way to withdraw it is to publish a version
without it.

### Fixed

- **The published bundle no longer carries internal text.** `tsup` inlines
  `@fleetless/contracts` into `dist/index.js` and `dist/index.cjs` with its doc
  comments intact, and it writes the path each inlined module came from as a
  comment beside it. In 3.0.0 those paths encoded a `git+ssh://` dependency
  specifier, so an internal hostname appeared **48 times** across the two
  bundles; the inlined comments carried German paragraphs and internal defect
  ids with them.

  The table this entry first carried cited "the same seventeen detectors",
  while the entry below it said the guard had fifteen classes and the guard
  itself asserted fifteen. No seventeen-detector artefact ever existed, so
  the numbers could not be reproduced from anything shipped. They are
  replaced here by a measurement of the two **published tarballs** with the
  guard as rebuilt in 3.0.2, which is a thing a reader can run:

  | class | 3.0.0 | 3.0.1 |
  |---|---:|---:|
  | terse schedule label | 134 | 0 |
  | German prose | 58 | 0 |
  | internal host or workspace name | 49 | 0 |
  | internal decision label | 44 | **2** |
  | a reference to this package rather than the reader's | 30 | 0 |
  | internal review codename | 28 | 0 |
  | a reference to a document the reader does not have | 26 | 0 |
  | longer schedule label | 16 | 0 |
  | how the behaviour was found | 16 | **2** |
  | internal defect id | 14 | 0 |
  | internal feature id | 4 | 0 |
  | the reference robot by name | 4 | 0 |
  | **total** | **423** | **4** |

  The four remaining in 3.0.1 are the subject of 3.0.2 below. They are here
  rather than in that entry because this is the entry that claimed zero.

  None of it appeared in this repository's own source, which is why no sweep of
  the source had found it. The fix is the contracts pin — `@fleetless/contracts`
  is a public npm package at an exact version now — plus a sweep of this
  repository's own comments.

- **`publishers.publish`, `commands.cancel`, `cameras.live` and the error
  re-exports pointed at README sections that did not exist.** One of them
  (`cancel`'s upgrade message) is a **runtime error** telling a developer to
  read "the README's Actions section" of a README whose sections were named
  something else. The README now has *Actions*, *Errors*, and *Publishers, and
  no teleop helpers*, and every pointer resolves.

### Added

- **`SECURITY.md`, `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md`**, and all three
  ship inside the tarball, so the README's links resolve from `node_modules` and
  from the npm page. `SECURITY.md` says what is in scope here — how this package
  handles tokens, the PKCE verifier and the `state` value — and that the cloud
  is not in this repository. Security reports go to **security@fleetless.dev**,
  which the README now states literally rather than only by link.
- **`repository` and `bugs.url`** in `package.json`, pointing at
  <https://github.com/fleetless/sdk>.
- **An `Errors` section in the README**, documenting the `FleetlessError` `code`
  you branch on, that `rate_limited` is surfaced with its `retry_after_ms` and
  never retried, and that `token_expired` is the one retry the SDK performs.
- **The SPDX header `// SPDX-License-Identifier: MIT`** on every source file and
  on all four published `dist/` files. `test/license-headers.test.ts` asserts it
  over the repository; `pnpm run test:pack` asserts it over the tarball's own
  bytes, which is the only place that can tell a stamped build from a stamped
  publish.
- **`test/published-prose.test.ts`**, which is what stops the top item here from
  happening again: fifteen detector classes over `dist/`, `src/`, `test/`,
  `scripts/` and the shipped markdown, with fixtures in both directions.

## [3.0.0] — 2026-09-06

Fleetless shows an app user **no page**. The developer's own UI owns every
screen — login, registration, verification, invitation acceptance, password
reset, the provider buttons, the MCP consent — and this release replaces the
SDK's auth surface with the JSON API those screens call. The hosted,
app-branded login and consent pages are gone from the platform, so they are
gone from here.

### Removed

- **`auth.beginHostedLogin` and `auth.completeHostedLogin`**, with
  `BeginHostedLoginOptions`, `HostedLoginRequest` and
  `CompleteHostedLoginOptions`. The `/oauth/authorize` + `/oauth/token` flow
  they drove no longer runs for app users. Use `auth.beginOidcLogin` and
  `auth.completeOidcLogin` for federated sign-in, or `auth.login` for a
  password.
- **`client.grants`** (`GrantsApi`, `grants.list`, `grants.revoke`), with the
  `ConsentGrantSummary` and `ConsentRevokeResponse` re-exports. The routes
  behind it are gone. The MCP consents an app user can withdraw are now
  `auth.listMcpGrants()` and `auth.revokeMcpGrant(clientId)`.
- **`auth.passwordResetUrl()`**. It pointed at a Fleetless-served page that is
  now the developer console's own, for Fleetless users rather than app users.
  An app user's reset is `auth.requestPasswordReset` and
  `auth.confirmPasswordReset`, in your own UI.
- **`LogoutResult`**, and with it everything `logout()` used to report about
  the identity provider behind a session. That apparatus belonged to the
  hosted login, where Fleetless owned the browser; an app that wants to end a
  provider session redirects there itself, knowing its own provider.
- **`no_hosted_login_attempt`** from `SDK_ERROR_CODES`. The case it named —
  nothing persisted for this attempt — still throws, as `state_mismatch`, and
  the message still says which of the two happened.
- `HttpClient.requestOAuth`, the SDK's only form-urlencoded call. Nothing
  reaches `/oauth/token` from here any more.

### Added

- **Registration and verification**: `auth.register({ email, password,
  displayName? })`, `auth.verifyEmail(token)`,
  `auth.resendVerification(email)`.
- **Recovery and invitations**: `auth.requestPasswordReset(email)`,
  `auth.confirmPasswordReset(token, newPassword)`,
  `auth.acceptInvitation({ token, password, displayName? })`. Every one of
  these that spends a mailed token stores the session it answers with, so a
  person is not asked to sign in again immediately after proving they can read
  the mail.
- **Federated sign-in, per app**: `auth.listProviders()` for the buttons,
  `auth.beginOidcLogin({ slug, redirectUri })` to build the start URL with
  PKCE, `auth.completeOidcLogin({ code, state, expectedState, codeVerifier })`
  to trade the one-time code for a session, and
  `auth.oidcErrorFromCallback(params)` to read a failed sign-in off the
  redirect back as a `FleetlessError`. The SDK builds the URL and **never
  navigates**; the app does.
- **The MCP consent screen**: `auth.mcpInteraction(id)`,
  `auth.approveMcpInteraction(id)`, `auth.denyMcpInteraction(id)`. Both
  decisions answer where to send the browser, a denial included.
- **The app user's own standing consents**: `auth.listMcpGrants()` and
  `auth.revokeMcpGrant(clientId)`.
- New option and result types: `RegisterOptions`, `AcceptInvitationOptions`,
  `ProviderButton`, `BeginOidcLoginOptions`, `OidcLoginRequest`,
  `CompleteOidcLoginOptions`, `McpInteractionDecision`. New wire re-exports:
  `ClientMcpInteraction`, `McpConsentGrant`, `ClientOidcErrorCode`.

### Changed

- **`ClientIdentity` renamed two fields**: `kind: 'end_user'` is now
  `'app_user'`, and `end_user_id` is now `app_user_id`. A rename rather than a
  kept key, deliberately — the old subject was a member of the org's one pool,
  the new one is a row belonging to exactly one app, and a consumer reading
  `.end_user_id` would have typechecked while meaning something subtly
  different.
- **`logout()` resolves with `void`**, not a `LogoutResult`. It still never
  rejects and still always clears the local store.
- **A `serverKey` client refuses session methods with a `FleetlessError` whose
  code is `invalid_option`**, where it used to throw a bare `Error` a caller
  could only catch by message. `me()`, `listProviders()`, `mcpInteraction()`
  and `oidcErrorFromCallback()` still work on one: the first is what a server
  key is for, the next two are reads the cloud answers without a credential,
  and the last touches no network.
- `state_mismatch` is now thrown by `completeOidcLogin`, before any request.
- Pinned to `@fleetless/contracts` `48acd56`.

### Verification

- The `auth` and OIDC suites now drive the SDK's **default** `fetch` against a
  real `node:http` server (`test/local-api.ts`) rather than a `vi.fn()`. Every
  assertion about a path, a method, a header or a body is made against bytes
  that actually left the process — which is what shows, for instance, that the
  two MCP decisions send no `content-type` on their bodyless `POST`, a header
  a fake `fetch` records as absent exactly as convincingly when it is wrong.

## [2.1.0] — 2026-09-04

### Added

- `InvokeOptions` is exported — the type of `actions.invoke`'s options
  argument, which a caller constructs and could not name.

### Changed

- Every exported member carries a doc comment; the generated SDK reference
  on docs.fleetless.dev is rendered from them.
- `InMemoryTokenStore` declares an explicit empty `constructor()`. It exists
  only to carry a doc comment: TypeDoc reflects a synthesized constructor
  for a class without one, and an undocumented member is what the reference
  is built to have none of. Behaviour is unchanged — the class had an
  implicit no-argument constructor before and has an explicit one now.

## [2.0.2] — 2026-09-04

No code change; the published `dist/` is byte-identical to 2.0.0.

### Changed

- The README's getting-started section speaks of the hosted platform only;
  the paragraph about pointing `apiUrl` at a local stack is gone. Fleetless
  is not offered for self-hosting.

## [2.0.1] — 2026-09-04

No code change; the published `dist/` is byte-identical to 2.0.0.

### Changed

- The contact address in the README and in `package.json` (`author`,
  `bugs`) is hello@fleetless.dev.
- The README's closing section states that the source repository is private
  and takes no outside contributions; the `CONTRIBUTING.md` it linked to is
  gone.

## [2.0.0] — 2026-09-04

The first release since 1.0.0, and it is a breaking one. The entries below are
the **complete** difference in the published surface, established by unpacking
`@fleetless/sdk@1.0.0` from npm and diffing its bundled `dist/index.d.ts`
against this tree's, declaration by declaration — not read off the commit log.
Everything not named here is byte-identical between the two builds.

### Removed

- **`client.auth.register(email, password)` and
  `client.auth.confirmRegistration(token)`.** Self-registration through the SDK
  is gone, with no successor. The org-central identity redesign removed per-app
  user pools: users belong to one pool per organisation and a group grows by
  invitation (or, once the federation work lands, by OIDC just-in-time
  provisioning). There is no client-side sign-up call any more, and the routes
  behind both methods no longer exist.
- **`client.auth.requestPasswordReset(email)` and
  `client.auth.confirmPasswordReset(token, newPassword)`.** Same reason: the
  routes are gone. Link the user to the platform's hosted reset page instead —
  `client.auth.passwordResetUrl()` builds the URL, and nothing about it is a
  network call.
- **The exported types `MailStatus` and `ClientRegisterResponse`**, which
  described `register()`'s result and went with it.
- **The error code `not_a_member`**, from `FleetlessErrorCode` and from
  `ERROR_CODES`. No route emits it any more. Removing a member of a
  string-literal union is a *compile-time* break for an exhaustive `switch` on
  `error.code` and for any `error.code === 'not_a_member'` comparison.

### Changed

- **`CameraDescriptor.snapshot_interval_ms` is now
  `CameraDescriptor.snapshot_interval_seconds`.** This is a rename **and a unit
  change**: the value is now seconds, so it is a thousand times smaller than
  the field it replaces. Following the compile error by renaming the property
  and nothing else silently gives you the wrong number — divide by 1000 as
  well, or read the field as the seconds it now is.
- **`UrdfCompleteness.missing` is no longer `string[]`.** It is now
  `{ uri: string; element: 'mesh' | 'texture' }[]`, so a caller can tell a
  missing mesh from a missing texture instead of reporting every gap as a
  mesh. `UrdfSceneResources.missing` (returned by `assets.prepareUrdfScene`)
  carries the same change; it is now typed as `UrdfCompleteness['missing']`.
  If you only want the URIs: `missing.map((m) => m.uri)`.
- **`client.auth.logout()` returns `LogoutResult`** rather than an inline
  `{ revoked: boolean }`. Additive in practice — `.revoked` is unchanged — but
  the result now also carries `idp_logout`, five separable facts about the
  session at the identity provider: `redirect` (with the URL to send the
  browser to), `not_federated`, `unsupported_by_idp`, `hint_unavailable`,
  `session_unknown`, or `null` when there was no response to report. Only
  `not_federated` means the user is fully signed out. The type is exported, so
  it can be named.
- Types and bundled contract values follow the platform's contracts at the
  release's pin.

### Added

- **`client.grants`**, an end user's own record of the OAuth clients they have
  authorized: `list()` returns `ConsentGrantSummary[]`, `revoke(clientId)`
  returns `ConsentRevokeResponse` and takes one grant back without touching the
  others. `GrantsApi`, `ConsentGrantSummary` and `ConsentRevokeResponse` are
  exported.
- **`client.auth.passwordResetUrl(): string`** — the hosted password-reset page
  for every user of the platform, served by the cloud. A pure string builder,
  no request; it is what replaces the two removed reset methods.
- **`client.assets.syncStatus(robotId, syncId)`** — the state of one asset sync
  run: how far it has got, and what it could not resolve or upload.
- **`AssetListResponse.active_sync`** — the sync currently running for the
  robot, or `null`. Nullable, and always present.
- **`ClientIdentity.act`** (optional) — `{ admin_user_id: string }`, the admin
  actually driving when the session is an impersonation. Absent on an ordinary
  session, which is not the same fact as an unknown actor.
- **`LogoutResult`** — exported; see `logout()` above.
- **Eight error codes** in `FleetlessErrorCode` / `ERROR_CODES`:
  `unknown_slug`, `capability_required`, `last_owner`, `group_not_deletable`,
  `group_in_use`, `target_state_conflict`, `mcp_access_denied`,
  `signup_closed`.
- **Licence (MIT) and package metadata.** The tarball now carries `LICENSE`
  and `CHANGELOG.md`, and the manifest an SPDX id, author, homepage, bugs
  address and keywords. Every version from this one on is published by the
  repository's own pipeline from a release tag; `npm publish` by hand is
  retired.

### Fixed

- **A CommonJS consumer can type the package.** The `exports` map offered
  `require` a JavaScript entry point but only ever an ESM `.d.ts` beside it,
  so under `node16`/`nodenext` resolution TypeScript refused the require with
  `TS1479` — the runtime worked, the types did not. Each condition now carries
  its own declarations (`dist/index.d.ts` for `import`, `dist/index.d.cts` for
  `require`), and `pnpm test:pack` typechecks both against the packed tarball.
  Present in 1.0.0.

## [1.0.0] — 2026-08-18

First published version.
