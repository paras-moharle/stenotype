# Registered student browsers

Students can register two browsers by default. In Students, open Manage and Registered devices to set a limit from 1 to 10 or select Unlimited, remove a browser, or reset the registry. Remove enough browsers before lowering a limit below the registration count. Removing or resetting a registration revokes any session bound to it. A browser can register again with valid credentials if a slot is available. Administrators have no registration limit. Sign-in still replaces the previous session for both roles.

The browser keeps a year-long opaque HttpOnly cookie after sign-out. HTTPS uses a Secure host-only cookie. Registration uses a per-account SHA-256 digest of a random browser token. The session digest stays server-side. Clearing cookies, using a different browser profile, or losing access to a browser may require an administrator to free a slot. The browser cookie can be copied by someone with access to it. The policy identifies a browser by possession of its cookie.

Valid credentials are checked before opening the registration transaction. It locks the student account, verifies current eligibility and credential revision, enforces the limit, and inserts the bound session. The existing trigger replaces any previous session inside that transaction. Admin limit changes, removal, and reset use the same account lock. A composite foreign key ties a session to a registration on the same account, and deleting that registration removes the bound session. In restricted storage mode an existing registered browser can still sign in. New registration requires available capacity.

Login History distinguishes a new registration, a sign-in from a registered browser, and a device-limit rejection. These events share existing audit retention and storage rules. Admins see a browser and OS label, short device ID, registration date, last sign-in, and whether the device has an active session. The labels come from the ordinary user-agent header and describe what the browser reports. Existing registrations get labels on their next recognized sign-in.

Login History flags three or more successes and two or more device-limit blocks within 15 minutes. It marks a switch from the last registered browser and replacement of a still-active student session. These are review signals. The Device changes filter shows the administrator, target student, action, and either the old and new limit or the number of registrations removed. Removal also records its device ID. Effective changes record one audit event in the same transaction and follow the existing retention for the target student.

## Migration and release

The additive migrations `20261201120000_student_devices` and `20261201130000_device_policy_audit` keep historical results, audit records, users, and current admin sessions. The follow-up keeps the original migration checksum and existing finite limits. It permits an explicit NULL policy for Unlimited and adds display and audit fields. Students with sessions from before the feature will need to sign in again. A current student session must have the matching browser cookie. Registered device rows live until administrator removal, reset, or account deletion.

Apply both migrations to an approved disposable database before starting this build there. The development preflight deliberately rejects a database with a pending migration. Before any production rollout, verify schema and runtime-role access to the new table, back up the database, stop old writers, apply the migration through the approved release process, and activate the compatible app. Old binaries ignore the binding, so block their deployment URLs from authenticating or serving protected sessions. Rehearse rollback on disposable data. A rollback to an older binary requires revoking student sessions before re-enabling it and verifying access through the previous policy. The additive schema can remain during application rollback.


## Local reconciliation measurements

A PostgreSQL 17 loopback fixture used 500 students, 500 active sessions, and 1,000 successful login events per layout. The candidate stored two registered browsers per student. The sizes include tables and indexes.

| Relation | b968ed7 | Reconciled Phase 4 |
|---|---:|---:|
| Student profiles | 184 KiB | 192 KiB |
| Sessions | 232 KiB | 264 KiB |
| Login history | 408 KiB | 456 KiB |
| Device registry | 0 KiB | 496 KiB |
| Total | 824 KiB | 1,408 KiB |

The increase was 584 KiB, about 1.17 KiB per student in this fixture. A synthetic administrator audit event averaged 144 bytes of row data before indexes and page overhead.

Two local production-mode builds used identical protected endpoints and 15 warm requests per operation. PostgreSQL statement counts include transaction boundaries and exclude asynchronous login auditing and maintenance. The sign-in sample for Phase 4 used a recognized browser after warm-up.

| Operation | b968ed7 statements | Phase 4 statements | b968ed7 median / p95 | Phase 4 median / p95 |
|---|---:|---:|---:|---:|
| Student sign-in | 12 | 13 | 58.95 / 61.54 ms | 55.43 / 60.14 ms |
| Session read | 2 | 2 | 2.43 / 3.15 ms | 1.95 / 2.49 ms |

A single first sign-in took 208.78 ms on the baseline and 211.46 ms with a fresh device on the candidate. These loopback samples establish statement and storage differences. Hosted latency remains unmeasured.
