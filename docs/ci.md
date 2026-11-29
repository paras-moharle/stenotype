# CI and deployment checks

Required CI runs on pull requests and pushes to main. Require both **Typecheck, lint, tests, build** and **Dependency and secret checks** in GitHub branch protection. Keep the check names stable. Extended regression runs weekly or on manual dispatch and should stay outside required checks. Both workflows cancel superseded runs in their own group. Documentation changes still run CI so required checks always report.

The required job installs frozen dependencies once, generates Prisma during postinstall, validates the schema and migration path, builds once, and runs four Chromium journeys against isolated PostgreSQL. It runs offline regressions, three database and three authenticated HTTP tests, and one capacity test. The capacity server sets its override separately. The parallel security job scans Git history and the checkout with pinned Gitleaks and audits high and critical dependency advisories. It uses the lockfile without installing application dependencies.

The extended job uses the same harness for 11 browser journeys on a fresh database with CPU and network throttling. It does not repeat static, security or HTTP checks. The runner checks exact selected test counts and zero skips. Browser diagnostics are collected before teardown and uploaded on failure for three days.

| Classification | Scope and rationale |
| --- | --- |
| Keep | Scoring, Unicode/punctuation behavior, timing, worker parity, auth/ownership, database concurrency, migrations and capacity tests cover distinct contracts. Local audit utilities remain because the audit runbook references them. |
| Merge | The isolated production harness handles both workflows and keeps fixture, process and diagnostics rules together. The student journey covers sign-in, blind practice, saved-result replacement and detail review. |
| Move | Responsive and contrast checks, detailed keyboard/focus, long custom input and remaining result review stay in the extended browser run. |
| Delete | Removed the mobile 20-row click-through, exact five-line browser geometry and underline decoration tests. Removed the source-string typing surface suite. Pure line-window tests still verify the calculations, and browser smoke coverage keeps first-key focus and actionable menu placement. |

## Local runs

After a frozen install with Node 24 and the pinned pnpm, use a fresh loopback PostgreSQL database per mode. Set `DATABASE_URL` and `STENO_INTEGRATION_DATABASE_URL` to the same disposable target, `STENO_DISPOSABLE_DB=YES`, `RUNNER_TEMP` to a scratch directory, a synthetic `BETTER_AUTH_SECRET`, and the synthetic admin, student and smoke credentials shown in the workflow. Set `STENO_CI_PORT` and `STENO_CI_CAPACITY_PORT` if the default ports are in use.

```bash
bash scripts/ci/verify.sh mandatory
# Switch to a separate empty disposable database first.
bash scripts/ci/verify.sh extended
```

For a running isolated build, `pnpm test:ui` runs extended browser coverage. Set `STENO_E2E_URL` and the browser fixture variables above. Add `STENO_SLOW_BROWSER=1` for throttling. Use `STENO_BROWSER_ARTIFACT_DIR` to choose a temporary diagnostics directory. `pnpm test:smoke` remains the authenticated HTTP command.

## Release configuration to confirm

For public repositories, GitHub Free supports protected branches and required checks. Verify that main requires PRs and both mandatory checks, including for administrators where appropriate. Vercel should use main for production and scope Preview separately to an isolated database. Hobby supports Standard Protection with Vercel Authentication, which protects Preview and deployment URLs while the production domain stays public. Verify the project’s actual settings. Required checks gate merging, while the Vercel Git integration handles deployments. Neither workflow deploys or applies production migrations. Follow the production migration runbook before merging a schema-dependent release.

- [GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches)
- [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection)
