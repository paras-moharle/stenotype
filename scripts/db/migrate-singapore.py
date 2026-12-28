#!/usr/bin/env python3
"""Guided Neon cutover. Never replaces an existing database or deploys code."""
import getpass
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import parse_qsl, unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
OLD = 'ep-solitary-dew-bbyzt8jr.c-15.us-east-1.aws.neon.tech'
MAIN = 'stenotype'
VERIFY = MAIN + '-verification'
RECOVER = MAIN + '-recovery'


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def confirm(word, message):
    print(message)
    require(input(f'Type {word} to continue: ').strip() == word, 'Stopped. No deployment was made.')


def api(project, key, path, create=None):
    conn = http.client.HTTPSConnection('console.neon.tech', timeout=45)
    try:
        conn.request('POST' if create else 'GET', '/api/v2/projects/' + project + path,
                     json.dumps(create) if create else None,
                     {'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'})
        response = conn.getresponse()
        require(200 <= response.status < 300,
                f'Neon returned HTTP {response.status}. Check project, API key and branch allowance in Console.')
        return json.load(response)
    finally:
        conn.close()


def branches():
    print('1. Open the SINGAPORE project in Neon. No rename needed. Check the displayed default branch before confirming.')
    project = input('Singapore project ID from the Console URL (not a connection string): ').strip()
    require(re.fullmatch('[a-z0-9-]{1,80}', project), 'Invalid project ID.')
    key = getpass.getpass('Temporary Neon API key with access to this project (hidden): ').strip()
    def request(path, create=None):
        return api(project, key, path, create)

    require(request('')['project']['region_id'] == 'aws-ap-southeast-1', 'Expected AWS Singapore.')
    found = {b['name']: b for b in request('/branches')['branches']}
    defaults = [name for name, branch in found.items() if branch.get('default')]
    require(len(defaults) == 1 and defaults[0] in (MAIN, 'production', 'Stenotype-sg'),
            'Expected one default branch named production, stenotype or Stenotype-sg. Check the project in Neon.')
    primary = defaults[0]
    print(f'Confirmed Singapore default branch: {primary}')
    parent = found[primary]['id']
    confirm('BRANCHES', f'Project {project}. Create missing verification and schema-only recovery branches. '
            'No existing branches will be reset. Additional compute may incur charges.')
    for name, mode in [(VERIFY, 'parent-schema'), (RECOVER, 'schema-only')]:
        if name not in found:
            result = request('/branches', {'branch': {'parent_id': parent, 'name': name, 'init_source': mode},
                                           'endpoints': [{'type': 'read_write'}]})
            found[name] = result['branch']
            for operation in result.get('operations', []):
                for _ in range(90):
                    status = request('/operations/' + operation['id'])['operation']['status']
                    if status == 'finished':
                        break
                    require(status not in ('failed', 'cancelled', 'skipped'), 'Check Neon branch creation in Console.')
                    time.sleep(2)
                else:
                    raise SystemExit('Neon is still working. Check Console before restarting.')
        # Creation responses can describe an intermediate branch state.
        # Re-read the exact ID on both initial setup and resumed runs.
        branch_id = found[name]['id']
        branch = request('/branches/' + branch_id)['branch']
        require(branch['id'] == branch_id and branch['name'] == name
                and branch['project_id'] == project and not branch['default']
                and branch_id != parent and not branch.get('expires_at'),
                f'Unexpected identity or expiry for {name}. Stop and check Neon.')
        source = branch.get('init_source')
        require(source in ('parent-schema', 'schema-only'),
                f'{name} is not schema-only. Existing branch left untouched.')
        reported = branch.get('parent_id')
        require(not reported or reported == parent,
                f'{name} reports another parent ({reported}). Expected {parent}. Stop and check Neon.')
        if name == VERIFY and not reported:
            confirm('ISOLATED', f'Neon reports {name} ({branch_id}) as {source} without a parent ID. '
                    'Its source cannot be confirmed. Continue only if this is the new empty verification '
                    'branch in your Singapore project. A separate database will be created for test data.')
        print(f'Checked {name} ({source}).')
    endpoints = request('/endpoints')['endpoints']
    hosts = {}
    for name in (primary, VERIFY, RECOVER):
        choices = [e['host'] for e in endpoints if e['branch_id'] == found[name]['id']
                   and e['type'] == 'read_write' and e['region_id'] == 'aws-ap-southeast-1']
        require(len(choices) == 1, f'Expected a single read/write compute on {name}.')
        hosts[name] = choices[0]
    require(len(set(hosts.values())) == 3, 'Branch endpoints must differ.')
    return primary, hosts


def validate(raw, host):
    u = urlsplit(raw)
    return (u.scheme in ('postgresql', 'postgres') and u.hostname == host and u.port in (None, 5432)
            and u.username and u.password and u.path == '/neondb' and not u.fragment
            and all(k in ('sslmode', 'channel_binding') for k, _ in parse_qsl(u.query))
            and re.fullmatch(r'[a-zA-Z_][a-zA-Z_0-9]*', unquote(u.username))
            and re.fullmatch(r'[a-zA-Z0-9_.~-]+', unquote(u.password)))


def connect(label, host):
    print(f'\n{label}  →  {host}\nNeon > Connect > neondb > pooling OFF. Copy only the direct URL.')
    while True:
        raw = getpass.getpass('Paste direct URL here, then press Enter (hidden): ').strip()
        try:
            if validate(raw, host):
                u = urlsplit(raw)
                db = dict(PGUSER=unquote(u.username), PGPASSWORD=unquote(u.password),
                          PGDATABASE='neondb', PGHOST=host, PGPORT='5432', PGSSLMODE='verify-full',
                          PGSSLROOTCERT='system', PGCHANNELBINDING='require', PGCONNECT_TIMEOUT='15')
                if host == OLD:
                    db['PGOPTIONS'] = '-c default_transaction_read_only=on'
                if sql(db, 'SELECT 1') == '1':
                    print('Connected with certificate verification.')
                    return db
        except (ValueError, subprocess.CalledProcessError):
            pass
        print('Check the selected branch, password, database and direct host. Ctrl+C stops safely.')


def run(db, *cmd, extra=None):
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'LANG') if k in os.environ}
    env.update(db)
    env.update(extra or {})
    return subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, check=True).stdout


def sql(db, query):
    return run(db, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', query).decode().strip()


def snapshot(db):
    tables = sql(db, "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1").splitlines()
    require({'session', 'StudentDevice', 'TypingAttempt', '_prisma_migrations', 'user'} <= set(tables),
            'Missing StenoType tables.')
    out = {}
    for name in tables:
        require(re.fullmatch('[A-Za-z_0-9]+', name), 'Unexpected table name.')
        rows = run(db, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c',
                   f"""SET TIME ZONE 'UTC'; COPY (SELECT to_jsonb(t)::text AS v
                   FROM public."{name}" t ORDER BY to_jsonb(t)::text COLLATE "C") TO STDOUT""")
        out[name] = (rows.count(b'\n'), hashlib.sha256(rows).digest())
    return out


def new_database(db, name):
    require(re.fullmatch('steno_[a-f0-9]{10}', name), 'Invalid database name.')
    run(db, 'createdb', '--maintenance-db=neondb', name)
    target = dict(db, PGDATABASE=name)
    sql(target, f'''ALTER DATABASE "{name}" SET timezone = 'UTC' ''')
    require(sql(target, 'SHOW timezone') == 'UTC', 'Check role timezone before migration.')
    return target


def restore(db, dump, schema=False):
    # A fresh PostgreSQL database already owns public. Keep its ownership
    # and grants while restoring every application object inside it.
    entries = run({}, 'pg_restore', '--list', str(dump)).splitlines(keepends=True)
    toc = dump.with_suffix('.toc')
    toc.write_bytes(b''.join(line for line in entries if not re.search(
        rb' (?:SCHEMA - public|COMMENT - SCHEMA public)(?: |$)', line)))
    run(db, 'pg_restore', '--use-list', str(toc), '--single-transaction', '--exit-on-error', '--no-owner', '--no-acl',
        *(['--schema-only'] if schema else []), '-d', db['PGDATABASE'], str(dump))


def app(db, *cmd, **extra):
    url = 'postgresql://{PGUSER}:{PGPASSWORD}@{PGHOST}:5432/{PGDATABASE}?sslmode=verify-full'.format(**db)
    run({}, *cmd, extra=dict(extra, DATABASE_URL=url))


def runtime_role(db, label):
    name = db['PGDATABASE']
    require(re.fullmatch('steno_[a-f0-9]{10}', name), 'Invalid target database.')
    role = name + '_app'
    sql(db, f'''BEGIN;
        CREATE ROLE {role} LOGIN;
        GRANT CONNECT ON DATABASE "{name}" TO {role};
        GRANT USAGE ON SCHEMA public TO {role};
        GRANT SELECT, INSERT, UPDATE, DELETE ON "user", "account", "session", "verification",
            "StudentProfile", "Dictation", "TypingAttempt", "ResultDeletionCutoff",
            "LoginAttempt", "StudentDevice", "AbuseBucket" TO {role};
        GRANT SELECT, INSERT ON "DictationReference" TO {role};
        COMMIT''')
    print(f'{label}: save a new unique runtime password for {role} in your password manager.')
    print('Enter it twice below. Use at least 24 random letters and digits.')
    subprocess.run(['psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-c', '\\password ' + role],
                   env=dict(db, PATH=os.environ['PATH'], HOME=str(Path.home())), check=True)
    while True:
        password = getpass.getpass(f'Paste the same {label} runtime password again to verify (hidden): ')
        if not re.fullmatch('[A-Za-z0-9_-]{24,128}', password):
            print('Expected 24–128 letters, digits, underscores or hyphens. Ctrl+C stops.')
            continue
        runtime = dict(db, PGUSER=role, PGPASSWORD=password)
        try:
            require(sql(runtime, 'SHOW timezone') == 'UTC', 'Runtime timezone must be UTC.')
            require(sql(runtime, """SELECT has_table_privilege('"TypingAttempt"','INSERT')
                AND NOT has_table_privilege('"_prisma_migrations"','SELECT')
                AND NOT has_schema_privilege('public','CREATE')""") == 't', 'Unexpected runtime privileges.')
            break
        except subprocess.CalledProcessError:
            print('Could not log in. Check the saved password or press Ctrl+C.')
    return runtime


def pooled(db, label):
    host = db['PGHOST'].replace('.', '-pooler.', 1)
    print(f'{label}: use only the restricted pooled connection for {db["PGDATABASE"]}.')
    print(f'Host {host}   Role {db["PGUSER"]}')
    print('If Neon does not show the SQL-created password, use the one you saved.')
    print('Use sslmode=verify-full. Do not put the owner credentials in Vercel.')
    if shutil.which('wl-copy') and os.getenv('WAYLAND_DISPLAY'):
        if input('Copy the complete pooled URL to the clipboard? Clipboard history may retain it. Type COPY or Enter to skip: ') == 'COPY':
            url = f'postgresql://{db["PGUSER"]}:{db["PGPASSWORD"]}@{host}/{db["PGDATABASE"]}?sslmode=verify-full'
            subprocess.run(['wl-copy'], input=url.encode(), check=True)
            input('Paste into Vercel DATABASE_URL, then press Enter to clear the current clipboard. ')
            subprocess.run(['wl-copy', '--clear'], check=True)


def pin_dev(test, folder):
    if input('Move local development to the new verification database too? Type LOCAL or press Enter to skip: ') != 'LOCAL':
        print('Local development remains on its previous verification host.')
        return
    config = ROOT / 'scripts/dev-config.mjs'
    local = ROOT / '.env.local'
    require(not local.is_symlink() and not config.is_symlink(), 'Refusing symlinked local configuration.')
    host = test['PGHOST']
    require(re.fullmatch(r'ep-[a-z0-9-]+(?:\.c-\d+)?\.ap-southeast-1\.aws\.neon\.tech', host),
            'Expected a direct Singapore verification host.')
    original = config.read_text()
    env = local.read_text()
    updated, n = re.subn(r"(?m)^export const verificationHost = '[a-z0-9.-]+';$",
                         f"export const verificationHost = '{host}';", original)
    url = 'postgresql://{PGUSER}:{PGPASSWORD}@{PGHOST}:5432/{PGDATABASE}?sslmode=verify-full'.format(**test)
    newenv, k = re.subn(r'(?m)^DATABASE_URL=.*$', 'DATABASE_URL="' + url + '"', env)
    require(n == k == 1, 'Could not identify the exact host and local URL. Nothing changed.')
    (folder / 'previous.env.local').write_text(env)
    (folder / 'previous-dev-config.mjs').write_text(original)
    for dest, value in [(config, updated), (local, newenv)]:
        with tempfile.NamedTemporaryFile(mode='w', dir=dest.parent, delete=False,
                                         prefix='.env.steno-') as f:
            f.write(value)
        os.replace(f.name, dest)
    print('Local verification host changed. Restart pnpm dev. Review the host-only Git diff.')
    print('Keep .env.local and the private backup directory out of Git.')


def check_ledger(db):
    expected = {p.parent.name: hashlib.sha256(p.read_bytes()).hexdigest()
                for p in (ROOT / 'prisma/migrations').glob('*/migration.sql')}
    rows = sql(db, '''SELECT migration_name, checksum FROM public."_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL''').splitlines()
    require(expected and len(rows) == len(expected) and
            dict(r.split('|') for r in rows) == expected, 'Migration checksums differ. Stop and review.')


def main():
    require(sys.stdin.isatty() and sys.stderr.isatty(), 'Run in a private interactive terminal.')
    os.umask(0o077)
    for command in ('createdb', 'pg_dump', 'pg_restore', 'psql', 'node', 'pnpm'):
        require(shutil.which(command), 'Missing ' + command)
    print('StenoType migration | US East → Singapore | no automatic deployment')
    print('Use freshly rotated passwords. Never paste a password into chat.')
    print('This copies production only. Old testing and recovery data stay in US East.')
    primary, hosts = branches()
    print('\n2. Revoke the temporary API key. Reset inherited branch passwords separately.')
    print('Do not reuse an exposed role password. Update any live consumers when rotating.')
    old = connect('OLD US East production', OLD)
    print('Ensure this is still the authoritative production endpoint. Stop if traffic has switched.')
    dbs = {name: connect('NEW Singapore ' + name, host) for name, host in hosts.items()}
    require(len({db['PGPASSWORD'] for db in [old, *dbs.values()]}) == 4,
            'Use different passwords for production, verification and recovery.')
    require(sql(old, 'SHOW transaction_read_only') == 'on', 'Source must be read-only.')
    check_ledger(old)
    name = 'steno_' + secrets.token_hex(5)
    print('\n3. The earlier Singapore neondb copy stays untouched. Review any unique Preview writes now.')
    confirm('CREATE', f'Create a new database called {name} on each of the three Singapore branches. '
            'Existing data and other databases will not be merged or replaced.')
    prod, test, recovery = [new_database(dbs[b], name) for b in (primary, VERIFY, RECOVER)]
    print('Preparing isolated verification database with synthetic accounts.')
    app(test, 'pnpm', 'exec', 'prisma', 'migrate', 'deploy')
    admin = getpass.getpass('Choose a NEW Preview-only admin password, 16–100 characters: ')
    student = getpass.getpass('Choose a DIFFERENT Preview-only student password, 16–100 characters: ')
    require(admin != student and all(16 <= len(p) <= 100 for p in (admin, student)), 'Invalid test passwords.')
    app(test, 'pnpm', 'db:seed', ADMIN_EMAIL='admin@example.test', STUDENT_EMAIL='student@example.test',
        ADMIN_PASSWORD=admin, STUDENT_PASSWORD=student, BETTER_AUTH_SECRET=secrets.token_hex(32),
        BETTER_AUTH_URL='http://localhost:3000')
    check_ledger(test)
    app(test, 'pnpm', 'db:verify')
    preview = runtime_role(test, 'Preview')
    pooled(preview, 'Preview')
    print(f"""
4. Preview only. Select {VERIFY} / {name}, role {preview["PGUSER"]}, pooling ON.
Set Preview DATABASE_URL in Vercel to that URL and use a separate Preview BETTER_AUTH_SECRET.
Set Preview BETTER_AUTH_URL to the exact stable branch origin and open only that domain.
Redeploy Preview. Test admin@example.test and student@example.test with your new passwords.
Create a test dictation, practice, save, reload, sign out and test device limits.
Ensure Preview and all old deployment aliases cannot write to the production targets.
Do not switch Production yet. Confirm CI passed and the deployment is ready.
""")
    confirm('FROZEN', '5. Block all production writers, including old deployments, background jobs and sign-ins. '
            'Drain pending requests. Keep the freeze through deployment. This script cannot enforce it.')
    folder = Path(tempfile.mkdtemp(prefix='stenotype-private-', dir=Path.home()))
    dump = folder / 'production.dump'
    print('Private backup directory:', folder)
    before = snapshot(old)
    run(old, 'pg_dump', '--format=custom', '--no-owner', '--no-acl', '--schema=public', '-f', str(dump))
    restore(prod, dump)
    restore(recovery, dump, True)
    require(snapshot(prod) == before == snapshot(old), 'Data changed or differs. Do not deploy.')
    empty = snapshot(recovery)
    require(empty.keys() == before.keys() and all(n == 0 for n, _ in empty.values()),
            'Recovery schema verification failed.')
    for db in (prod, recovery):
        app(db, 'pnpm', 'db:check-sync')
    check_ledger(prod)
    app(prod, 'pnpm', 'db:verify')
    app(prod, 'pnpm', 'exec', 'prisma', 'migrate', 'status')
    runtime = runtime_role(prod, 'Production')
    require(runtime['PGPASSWORD'] != preview['PGPASSWORD'], 'Use distinct runtime passwords.')
    pooled(runtime, 'Production')
    print('Verified table contents, schema, migration status, session trigger and integrity.')
    for table, (count, _) in before.items():
        print(f'  {table}: {count}')
    print(f"""
6. Keep traffic blocked. Neon Connect → {primary} → database {name} → role {runtime["PGUSER"]} → pooling ON.
Use that URL for Vercel Production DATABASE_URL. Keep the original production auth secret
and exact production origin. Deploy the approved sin1 revision while traffic is blocked.
Recovery is schema only. Never use it as the application database.
""")
    confirm('DEPLOYED', 'Confirm the deployment is ready and all writers are still paused.')
    require(snapshot(old) == before == snapshot(prod), 'Drift detected. Keep traffic blocked and reconcile.')
    print('Final data comparison passed. Confirm the deployed target privately before reopening traffic.')
    print('Check login, saved scores, device limits and logout. Retain both backups and disable old writers.')
    print('After writes resume, reconcile new data before any rollback to the old database.')
    pin_dev(test, folder)


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(f'{error.cmd[0]} failed (exit {error.returncode}). Stop cutover. Existing targets were retained.')
    except (KeyboardInterrupt, EOFError, OSError, ValueError, KeyError, http.client.HTTPException):
        sys.exit('Stopped. Check Neon and deployment state. No automatic rollback or cleanup was performed.')
