# @fleetless/sdk

[![npm version](https://img.shields.io/npm/v/@fleetless/sdk)](https://www.npmjs.com/package/@fleetless/sdk)
[![npm downloads](https://img.shields.io/npm/dm/@fleetless/sdk)](https://www.npmjs.com/package/@fleetless/sdk)
[![license MIT](https://img.shields.io/npm/l/@fleetless/sdk)](LICENSE)
[![node >=20](https://img.shields.io/node/v/@fleetless/sdk)](https://nodejs.org)

**Your robot as an API, and the client that calls it.**

[Fleetless](https://fleetless.dev) turns a ROS 2 robot into a hosted REST and
realtime API. The robot runs the Fleetless Bridge, and in the
[Fleetless Console](https://console.fleetless.dev) a developer picks which
topics, services, actions, publishers and cameras it exposes, each under a
stable slug and behind a role. Your app talks to those slugs over HTTPS and
never learns a ROS name, a topic type or a message definition.

This package is the official TypeScript client for that API. It handles the
sessions, the reconnects, the subscriptions and the errors, so your code only
has to deal with your robot. It works with any framework and ships ESM, CJS
and types.

Fleetless is in open beta: sign up at <https://console.fleetless.dev/signup>.

## ✨ What you can do with it

- Find your robots and read what your role lets you do on each (slugs,
  units, parameter schemas) before you draw a screen.
- Read datapoints once, subscribe to them live over one reconnecting
  WebSocket, or query their recorded history.
- Run actions and call services by slug, with feedback, progress and
  results as they arrive. A result over 1.5 MiB as JSON is more than the
  robot sends: the job keeps its state, `result` is `null` and
  `job.result_omitted` says how large it was.
- Publish messages to a topic, behind a failsafe the robot enforces
  itself the moment your app goes quiet.
- Show cameras: a snapshot that is always there, or live video over
  WebRTC that starts with the first viewer and stops with the last.
- Follow jobs, sync assets, and render the robot's URDF with its meshes.
- Keep your app's own data in collections a developer defines in the
  console: records you list, search, write and follow live, under the same
  roles as everything else.
- Sign your users in from screens that are entirely yours: registration,
  verification, invitations, password reset, single sign-on and MCP consent.
  Fleetless renders a page for an app user only behind a mailed link or an MCP
  sign-in, and only while your app sets no URL of its own for it.
- Branch on errors instead of parsing them: every refusal is a
  `FleetlessError` with a stable `code`.

## 🚀 Getting started

```sh
npm i @fleetless/sdk
```

That installs `latest`, the version the Fleetless cloud runs in production. A
newer release may already be on npm under the dist-tag `staging` while it is
being tested; `next` carries pre-releases.

You need an app identifier and an app user of that app, both created in
the console. A console login is a Fleetless user, from a different identity
space, and will not sign in here.

```ts checked
import { createClient } from '@fleetless/sdk'

const client = createClient({
  apiUrl: 'https://api.fleetless.dev',
  appIdentifier: 'warehouse_dash', // your app's identifier, shown in the console
})

await client.auth.login('user@example.com', 'correct-horse-battery')

const robotId = '4f2c1a90-7b3e-4d51-9c86-0a1b2c3d4e5f' // the console shows it

// One-shot read.
const battery = await client.datapoints.get(robotId, 'battery_percentage')
console.log(battery.value, battery.timestamp_ms)

// Live updates: the current value first, then every change.
const subscription = client.datapoints.subscribe(robotId, 'battery_percentage', {
  onEvent: (event) => console.log(event.value, event.timestamp_ms),
  onError: (error) => console.error(error.code, error.message),
})

// Later:
subscription.unsubscribe()
await client.auth.logout()
```

`battery_percentage` is a slug you chose in the console, not a ROS topic.
Rename the node on the robot and your app never notices. Rename the slug and
it does.

The SDK runs wherever `fetch` and `WebSocket` exist: browsers, webviews,
Node 22 and newer, or server-side with a server key instead of a user session.
Node 20 does REST fine but ships no global `WebSocket`, so realtime there needs
one passed in through the `WebSocket` option.

Before drawing your app's sign-in screen, read its public policy:

```ts
const { password, emailCode, twoFactor } = await client.auth.signInMethods()
// twoFactor is 'off', 'optional' or 'required'; it is app policy, not enrollment.
// It is null when the cloud sends no policy the SDK recognises (an older cloud):
// treat that as a failed read and offer no two-factor action, never as 'off'.
// listProviders() separately returns only federated sign-in buttons.
```

## 🗂️ Collections

Besides what the robot exposes, an app has data of its own: collections a
developer defines in the console, such as a logbook per robot, a list of
components with their locations, or one settings record per robot. Each has
typed fields and says which roles may read, create, update and delete. The
records are read and written as the signed-in user, or with a server key.

```ts
import type { CollectionRecord } from '@fleetless/sdk'

// What this caller may read, with the fields and what they may do with each,
// and the schema version they belong to.
const { version, collections } = await client.collections.definitions()

// A subscription delivers changes, not a snapshot. Once the cloud has confirmed it,
// `onReady` is called: list there, and every change after that reaches the callback.
// After a dropped connection nothing is replayed, but `onReady` is called again.
// The SDK does not handle what `onReady` returns, so a failing `list` is caught here.
let records: CollectionRecord[] = []
const reload = async () => {
  try {
    records = (await client.collections.list('logbook', { robot: robotId, sort: ['-created_at'], limit: 20 })).records
  } catch (error) {
    console.error('Could not read the logbook', error)
  }
}
const unsubscribe = client.collections.subscribe('logbook', { robot: robotId, onReady: reload }, (change) => {
  console.log(change.event, change.id, change.record?.display)
})

// Search and filter run in the cloud.
await client.collections.list('components', { search: 'quad xtd1', filter: { position_m: { gte: 2 } }, sort: ['position_m'] })

// Write. A `one_per_robot` collection has exactly one record per robot.
await client.collections.create('logbook', { text: 'Replaced the left wheel' }, { robot: robotId })
const settings = await client.collections.get('robot_settings', { robot: robotId })
await client.collections.update('robot_settings', settings.id, { max_linear_speed: 0.6 }, { expectedRevision: settings.revision })

unsubscribe()
```

An update that names `expectedRevision` is refused with `record_changed` when
somebody saved first, and `recordChangedDetails.parse(error.details)` tells you
the revision the record is at now. The other refusals specific to records keep
their own codes too: `required_missing`, `reference_invalid` and
`record_referenced`.

## 📚 Documentation

Everything past this point lives at [docs.fleetless.dev](https://docs.fleetless.dev).

- [SDK reference](https://docs.fleetless.dev/reference/sdk/): every
  method, every option, and what each one deliberately does not do.
- [Getting started](https://docs.fleetless.dev/getting-started/): from a
  robot that has never connected to a value in your app.
- [App Starter](https://docs.fleetless.dev/recipes/app-starter/): every
  sign-in screen, already built, on this SDK.
- [Manage users and roles](https://docs.fleetless.dev/concepts/manage-users-and-roles/):
  the two identity spaces, and what a refusal licenses your UI to claim.
- [REST and realtime API](https://docs.fleetless.dev/reference/api/):
  the wire underneath this package.
- [CHANGELOG.md](CHANGELOG.md): what changed in each version.

Questions, bug reports and feature requests: hello@fleetless.dev.

## 🔒 Reporting a security issue

Email **security@fleetless.dev** rather than opening a public issue.
[SECURITY.md](SECURITY.md) says what is in scope for this package (tokens,
the PKCE verifier, the `state` value) and what belongs to the platform.

## 🤝 Contributing

Pull requests are welcome on GitHub, at <https://github.com/fleetless/sdk>,
after reading [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, the checks and
the Contributor Licence Agreement. Questions go to <hello@fleetless.dev>.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## 📜 Licence

MIT: see [LICENSE](LICENSE). Maintained by
[Dehne Robotik GmbH](https://dehne-robotik.de).
