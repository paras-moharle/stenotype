# StenoType

[Open StenoType](https://stenotype.vercel.app) · [Run locally](#development) · [Test guide](docs/ci.md) · [Reliability notes](docs/production-reliability-incident.md)

StenoType is a typing and stenography practice site. Start a free drill without an account, or sign in as a student to practise custom passages and transcribe recorded dictations.

| Mode | Practice | Result |
| --- | --- | --- |
| Free | Choose a curated passage, a timed run or a 30-word drill. | Review the attempt in the current workspace. |
| Custom | Prepare up to five passages and optionally hide the reference. | Text stays in browser memory. Save a copy before leaving. |
| Dictation | Study a transcript separately or open the recording on YouTube and type blind. | Review your text against the original. A new saved result replaces the previous one for that exercise. |

## How results and accounts work

The browser worker aligns text during practice. The server evaluates dictations against the reference tied to the practice ticket. Current scoring uses V3. Historical V1 and V2 results retain their scoring versions. Compare attempted accuracy with completion when reviewing a short attempt.

Administrators manage students, registered browsers, sessions, exercises and saved results. Each account has one active session. Students start with a limit of two registered browsers, adjustable by an administrator. See [device policy](docs/student-devices.md) and [practice content](docs/practice-content.md).

## Code map

Next.js App Router pages and APIs live in `app/`. Shared React and Tailwind UI lives in `components/`. See `lib/` for Better Auth session checks, scoring and data access, and `prisma/` for the PostgreSQL schema and migration history.

## Development

Use Node.js **22.12 or later in the 22.x line**, or **24 or later**, and pnpm **12.19.0**. CI uses Node 24. Development uses an approved, fully migrated disposable Neon database. Use existing disposable accounts.

1. Create a private environment file without replacing an existing one:

   ```fish
   test -e .env.local; or install -m 600 .env.example .env.local
   ```

2. Edit `.env.local` privately. Set `DATABASE_URL` to the approved direct disposable connection, `BETTER_AUTH_URL=http://localhost:3000`, and a local-only `BETTER_AUTH_SECRET` generated with `openssl rand -hex 32`. Remove conflicting shell exports. Keep credentials out of Git.
3. Install and start:

   ```fish
   pnpm install --frozen-lockfile
   and pnpm dev
   ```

Installation generates the Prisma client and requires a datasource URL in the environment. Development startup verifies the database target, TLS, migration ledger and key schema requirements. Startup never migrates or seeds. For direct LAN access, configure an explicit trusted origin and bind address. For an HTTPS tunnel, use its exact public origin as `BETTER_AUTH_URL` and restart. The canonical HTTPS origin enables secure session cookies.

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Preflight and development server |
| `pnpm typecheck`, `pnpm lint` | Static checks |
| `pnpm test` | Offline regressions, with integration tests gated |
| `pnpm build`, `pnpm start` | Generate Prisma and build, then serve production output |
| `pnpm test:smoke`, `pnpm test:ui` | HTTP and Chromium verification with the documented environment |
| `pnpm db:check-sync`, `pnpm db:verify` | Schema drift and integrity checks against an explicitly selected database |

## Verification and release

Follow the [CI guide](docs/ci.md) for isolated PostgreSQL fixtures and the Chromium smoke and extended suites. Local offline checks omit environment-gated tests. Use synthetic accounts and a disposable database for integration tests. Keep credentials, network captures and database exports outside Git.

Before promotion, verify Preview isolation and review the [release runbook](docs/production-database-release.md), [database rollout](DATABASE_ROLLOUT.md), [promotion options](docs/database-promotion-assessment.md) and [capacity limits](docs/neon-free-capacity.md). Use a separate authentication secret for each environment.

See the [engineering verification guide](docs/engineering-verification.md) for test procedures and the [stabilization archive](docs/archive/stabilization/) for historical evidence.
