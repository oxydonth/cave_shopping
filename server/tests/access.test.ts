// privacy: sample-data
// Who may do what. The checks return what they found wrong, so that the same
// checks can be run against deliberately broken versions, which they must catch.
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { snake, TABLE_NAMES, TABLES } from '../../src/sync/tables.ts';
import { asService, asUser, networkOf, newToken, rows } from './harness.ts';
import {
  breakFunction,
  claim,
  contents,
  newId,
  own,
  personA,
  personB,
  prepare,
  pull,
  push,
  registry,
  sent,
  setShare,
  stamp,
  world,
  type Prepared,
  type Registered,
  type World,
} from './world.ts';

let prepared: Prepared;
beforeAll(async () => {
  prepared = await prepare();
}, 60_000);

async function withWorld<T>(fn: (w: World) => Promise<T>): Promise<T> {
  const w = await world(prepared);
  try {
    return await fn(w);
  } finally {
    await w.db.close();
  }
}

// Strangers ---------------------------------------------------------------------

type As = <T>(fn: () => Promise<T>) => Promise<T>;

/** Everyone who is not one of household A's two people. */
const strangers = (w: World): [string, As][] => [
  ['no session', (fn) => asUser(w.db, null, fn)],
  ['invented session', (fn) => asUser(w.db, { token: newToken(), network: networkOf('person-a') }, fn)],
  ['another network account', (fn) => asUser(w.db, { token: w.a.token, network: networkOf('person-c') }, fn)],
  ['expired session', (fn) => asUser(w.db, w.old, fn)],
  ['the other household', (fn) => asUser(w.db, w.c, fn)],
  ['the service itself', (fn) => asService(w.db, w.a, fn)],
  ['the offer job', (fn) => asService(w.db, null, fn, 'caveshop_offers')],
];

/** The number of rows touched, or -1 if the statement was refused. */
async function touched(as: As, db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  try {
    return await as(async () => {
      const result = await db.query(sql, params);
      return result.affectedRows ?? 0;
    });
  } catch {
    return -1;
  }
}

const claims = (db: PGlite) => rows(db, 'select * from private.members order by user_id');

async function strangersReachNothing(w: World): Promise<string[]> {
  const wrong: string[] = [];
  const tables = await registry(w.db);
  const before = JSON.stringify([await contents(w.db, w.home), await claims(w.db)]);
  const sample = await contents(w.db, w.home);
  for (const [who, as] of strangers(w)) {
    for (const { name, owner_column, writer } of tables) {
      const t = `public."${name}"`;
      const report = (what: string) => wrong.push(`${who}: ${what} ${name}`);
      try {
        const [seen] = await as(() =>
          rows<{ n: number }>(w.db, `select count(*)::int as n from ${t} where household_id = $1`, [w.home]),
        );
        if (seen!.n > 0) report('reads');
      } catch {
        // Refused.
      }
      const row = sample[name]![0] as { id: string; stamps: object };
      const higher = { ...row, deleted: true, stamps: { ...row.stamps, life: stamp(Date.now(), 2) } };
      const populate = `insert into ${t} select * from jsonb_populate_record(null::${t}, $1)`;
      const key = ['household_id', ...(owner_column ? [owner_column] : []), 'id'].join(', ');
      const attempts: [string, string, unknown[]][] = [
        ['inserts into', populate, [{ ...higher, id: newId() }]],
        [
          'updates',
          `update ${t} set deleted = true, stamps = $2 where household_id = $1`,
          [w.home, higher.stamps],
        ],
        [
          'upserts into',
          `${populate} on conflict (${key}) do update set deleted = true, stamps = excluded.stamps`,
          [higher],
        ],
        ['deletes from', `delete from ${t} where household_id = $1`, [w.home]],
      ];
      for (const [what, sql, params] of attempts) {
        if ((await touched(as, w.db, sql, params)) > 0) report(what);
      }
      if ((await touched(as, w.db, `truncate ${t} cascade`)) >= 0) report('truncates');
      if (writer === 'people' && (who === 'the other household' || who === 'no session')) {
        // Foreign ids through push.
        try {
          const reply = await push(w.db, who === 'no session' ? null : w.c, [
            { table: name, row: { ...higher, household_id: w.home } },
          ]);
          if ((reply.rows ?? []).length > 0) report('pushes into');
        } catch {
          // Refused.
        }
      }
    }
    const calls: [string, string, unknown[]][] = [
      ['claims', 'select private.claim_person($1) as r', [personB]],
      ['shares', 'select private.set_share($1, true) as r', ['t_weight']],
      ['wipes', 'select private.wipe_household() as r', []],
      ['settles', 'select private.settle_wipe($1, true) as r', [[newId()]]],
      ['confirms', 'select private.password_confirm($1) as r', [newToken()]],
      ['reads the registry of attempts', 'select * from private.attempts', []],
      ['reads accounts', 'select * from private.accounts', []],
      ['reads sessions', 'select * from private.sessions', []],
      ['creates a household', "select private.create_household('{x}', '{}', '{}')", []],
      ['restores', 'select private.after_restore()', []],
      ['unclaims', 'select private.unclaim($1)', ['person-a']],
      ['resets', 'select private.reset_account($1, $2, $2)', ['person-a', newToken()]],
    ];
    for (const [what, sql, params] of calls) {
      try {
        const [made] = await as(() => rows<{ r?: unknown }>(w.db, sql, params));
        // The other household may call what a person may; it must reach only itself.
        if (made?.r !== false && !(who === 'the other household' && what === 'shares'))
          wrong.push(`${who}: ${what}`);
      } catch {
        // Refused.
      }
    }
    try {
      const reply = await as(async () => {
        const [made] = await rows<{ r: { rows?: { row: { household_id: string } }[] } }>(
          w.db,
          'select public.pull(0, null, 1) as r',
        );
        return made!.r;
      });
      if (reply.rows?.some((r) => r.row.household_id === w.home)) wrong.push(`${who}: pulls`);
    } catch {
      // Refused.
    }
  }
  if (JSON.stringify([await contents(w.db, w.home), await claims(w.db)]) !== before) {
    wrong.push('household A changed');
  }
  return wrong;
}

// The catalogue ------------------------------------------------------------------

/** Every function a role may run. A new one has to be added here on purpose. */
const FUNCTIONS: Record<string, string[]> = {
  authenticated: [
    'private.claim_person',
    'private.context',
    'private.current_user_id',
    'private.lock_household',
    'private.my_household',
    'private.my_person',
    'private.network_hash',
    'private.registry',
    'private.session_hash',
    'private.set_share',
    'private.settle_wipe',
    'private.shared_people',
    'private.wipe_household',
    'public.pull',
    'public.push',
  ],
  caveshop_app: [
    'private.password_change',
    'private.password_confirm',
    'private.password_start',
    'private.session_info',
    'private.signin_finish',
    'private.signin_start',
    'private.signout',
  ],
  caveshop_offers: ['private.begin_offer_run', 'private.offer_job_config', 'private.replace_offers'],
  caveshop_backup: [],
  public: [],
};

const STANDARD = ['household_id', 'id', 'deleted', 'stamps', 'seq', 'updated_at'];
const sorted = (list: string[]) => JSON.stringify([...list].sort());

async function catalogue(db: PGlite): Promise<string[]> {
  const wrong: string[] = [];
  const tables = new Map((await registry(db)).map((t) => [t.name, t]));
  const present = await rows<{ name: string; rls: boolean; columns: string[]; triggers: string[] }>(
    db,
    `select c.relname as name, c.relrowsecurity as rls,
       array(select attname::text from pg_attribute where attrelid = c.oid and attnum > 0 and not attisdropped)
         as columns,
       array(select tgname::text from pg_trigger where tgrelid = c.oid and not tgisinternal and tgenabled = 'O')
         as triggers
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')`,
  );
  const policies = await rows<{
    tablename: string;
    policyname: string;
    cmd: string;
    roles: string;
    rule: string;
  }>(
    db,
    `select tablename, policyname, cmd, roles::text as roles, coalesce(qual, '') || ' ' || coalesce(with_check, '') as rule
     from pg_policies where schemaname = 'public'`,
  );

  for (const name of TABLE_NAMES) {
    // Tables of later packages come with their own migrations.
    if (TABLES[name].position < 59 && !tables.has(name)) wrong.push(`${name} is missing`);
    if (name.startsWith('offer') && !tables.has(name)) wrong.push(`${name} is missing`);
  }

  for (const { name, rls, columns, triggers } of present) {
    const t: Registered | undefined = tables.get(name);
    if (!t) {
      wrong.push(`${name} was not registered`);
      continue;
    }
    if (!rls) wrong.push(`${name}: no row-level security`);
    const server = t.writer === 'server';
    if (sorted(triggers) !== sorted([server ? 'seq' : 'merge'])) wrong.push(`${name}: triggers`);
    if (
      sorted(columns) !== sorted([...new Set([...STANDARD, ...t.fixed, ...Object.values(t.groups).flat()])])
    ) {
      wrong.push(`${name}: columns that are not fixed and in no group`);
    }

    const own = policies.filter((p) => p.tablename === name);
    if (
      sorted(own.map((p) => `${p.policyname} ${p.cmd}`)) !==
      sorted(server ? ['r SELECT'] : ['r SELECT', 'i INSERT', 'u UPDATE'])
    ) {
      wrong.push(`${name}: policies`);
    }
    for (const p of own) {
      if (p.roles !== '{authenticated}') wrong.push(`${name}: policy ${p.policyname} for ${p.roles}`);
      if (!p.rule.includes('my_household')) wrong.push(`${name}: policy ${p.policyname} without household`);
      const ofOnePerson = t.owner_column !== null && (p.cmd !== 'SELECT' || t.read_by !== 'household');
      if (ofOnePerson && !p.rule.includes('my_person'))
        wrong.push(`${name}: policy ${p.policyname} without owner`);
    }

    const def = (TABLES as Record<string, (typeof TABLES)[keyof typeof TABLES]>)[name];
    if (def) {
      const groups = Object.fromEntries(
        Object.entries({ ...def.groups, life: ['deleted'] }).map(([g, cols]) => [
          g,
          (cols as string[]).map(snake).sort(),
        ]),
      );
      const stored = Object.fromEntries(Object.entries(t.groups).map(([g, cols]) => [g, [...cols].sort()]));
      const same = (a: Record<string, unknown>, b: Record<string, unknown>) =>
        sorted(Object.entries(a).map((e) => JSON.stringify(e))) ===
        sorted(Object.entries(b).map((e) => JSON.stringify(e)));
      if (!same(groups, stored)) wrong.push(`${name}: groups differ from tables.ts`);
      if (sorted(t.fixed) !== sorted(def.fixed.map(snake)))
        wrong.push(`${name}: fixed columns differ from tables.ts`);
      if (t.position !== def.position) wrong.push(`${name}: position differs from tables.ts`);
      if (t.read_by !== def.read) wrong.push(`${name}: readers differ from tables.ts`);
      if ((t.owner_column !== null) !== def.owner) wrong.push(`${name}: owner differs from tables.ts`);
      if (t.writer !== def.writer) wrong.push(`${name}: writer differs from tables.ts`);
    } else if (!name.startsWith('t_')) {
      wrong.push(`${name} is not in tables.ts`);
    }

    for (const role of ['authenticated', 'caveshop_app', 'caveshop_offers', 'caveshop_backup', 'public']) {
      const [held] = await rows<{ p: string[] }>(
        db,
        `select array(
           select v from unnest('{SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN}'::text[]) v
           where has_table_privilege($1, $2, v)
             or (v in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege($1, $2, v))
         ) as p`,
        [role, `public."${name}"`],
      );
      const allowed =
        role === 'authenticated'
          ? server
            ? ['SELECT']
            : ['SELECT', 'INSERT', 'UPDATE']
          : role === 'caveshop_backup'
            ? ['SELECT']
            : [];
      if (sorted(held!.p) !== sorted(allowed)) wrong.push(`${name}: ${role} holds ${held!.p.join()}`);
    }
  }

  const functions = await rows<{ name: string; definer: boolean; config: string | null; may: string[] }>(
    db,
    `select n.nspname || '.' || p.proname as name, p.prosecdef as definer, p.proconfig::text as config,
       array(select r from unnest($1::text[]) r where has_function_privilege(r, p.oid, 'execute')) as may
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')`,
    [Object.keys(FUNCTIONS)],
  );
  for (const f of functions) {
    if (f.definer && !f.name.startsWith('private.')) wrong.push(`${f.name}: definer outside private`);
    if (f.config !== '{"search_path=\\"\\""}') wrong.push(`${f.name}: search_path ${f.config}`);
  }
  for (const [role, expected] of Object.entries(FUNCTIONS)) {
    const held = functions.filter((f) => f.may.includes(role)).map((f) => f.name);
    if (sorted(held) !== sorted(expected)) wrong.push(`${role} may run ${held.sort().join()}`);
  }

  const roles = await rows<{ name: string; super: boolean; bypass: boolean; member: string[] }>(
    db,
    `select r.rolname as name, r.rolsuper or r.rolcreaterole or r.rolcreatedb as super, r.rolbypassrls as bypass,
       array(select g.rolname || case when m.inherit_option then ' inherited' else '' end
             from pg_auth_members m join pg_roles g on g.oid = m.roleid where m.member = r.oid) as member
     from pg_roles r where r.rolname = 'authenticated' or r.rolname like 'caveshop%'`,
  );
  const memberships: Record<string, string[]> = {
    caveshop_app: ['authenticated'],
    caveshop_backup: ['pg_read_all_data inherited'],
  };
  for (const r of roles) {
    if (r.super || r.bypass !== (r.name === 'caveshop_backup')) wrong.push(`${r.name}: too powerful`);
    if (sorted(r.member) !== sorted(memberships[r.name] ?? []))
      wrong.push(`${r.name}: member of ${r.member.join()}`);
  }

  const [schemas] = await rows<{ open: boolean }>(
    db,
    `select has_schema_privilege('public', 'public', 'usage') or has_schema_privilege('public', 'private', 'usage')
       or has_schema_privilege('authenticated', 'public', 'create')
       or has_schema_privilege('authenticated', 'private', 'create') as open`,
  );
  if (schemas!.open) wrong.push('a schema is open');
  const [secrets] = await rows<{ n: number }>(
    db,
    `select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace,
       unnest('{authenticated,caveshop_app,caveshop_offers,public}'::text[]) r
     where s.nspname = 'private' and c.relkind = 'r' and has_table_privilege(r, c.oid, 'select,insert,update,delete')`,
  );
  if (secrets!.n > 0) wrong.push('a private table is open');
  return wrong;
}

// Weight and ratings -------------------------------------------------------------

const kilos = async (w: World, who: 'a' | 'b', since = 0) => {
  const reply = await pull(w.db, w[who], since);
  return reply.rows.filter((r) => r.table === 't_weight').map((r) => Number(r.row.kg));
};

/** A writes down weight and height; B must see nothing of it unless A shares. */
async function weightStaysPrivate(w: World): Promise<string[]> {
  const wrong: string[] = [];
  const expectThat = (ok: boolean, what: string) => ok || wrong.push(what);
  const heard: string[] = [];
  const stop = await w.db.listen('caveshop', (payload) => heard.push(payload));

  expectThat((await kilos(w, 'b')).join() === '72.5', 'B sees weight that is not shared');
  const [direct] = await asUser(w.db, w.b, () =>
    rows<{ n: number }>(w.db, 'select count(*)::int as n from public.t_weight where person_id = $1', [
      personA,
    ]),
  );
  expectThat(direct!.n === 0, 'B selects the other person’s weight');

  // B guesses the id: B gets a row of their own, A's stays.
  const mine = { person_id: personB, date: '2027-01-04', kg: 80 };
  await push(w.db, w.b, [sent('t_weight', '10000000-0000-4000-8000-000000000001', mine, ['kg'])]);
  const theirs = await push(w.db, w.b, [
    sent('t_weight', '10000000-0000-4000-8000-000000000001', { ...mine, person_id: personA }, ['kg']),
  ]);
  expectThat(theirs.rejected[0]?.code === '42501', 'B writes for A');
  expectThat((await kilos(w, 'a')).join() === '61.5', 'B changed or A sees the other’s unshared weight');

  heard.length = 0;
  await push(w.db, w.a, [
    sent('t_weight', newId(), { person_id: personA, date: '2027-01-05', kg: 61 }, ['kg']),
  ]);
  await push(w.db, w.a, [sent('t_prefs', newId(), { person_id: personA, height_cm: 172 }, ['height'])]);
  await new Promise((done) => setTimeout(done, 20));
  expectThat(
    heard.length === 2 && heard.every((p) => p === `person:${personA}`),
    'the signal of a private change reaches the household',
  );

  const cursor = (await pull(w.db, w.b)).next;
  expectThat((await setShare(w.db, w.b, 't_prefs', true)) === false, 'a private table can be shared');
  expectThat(await setShare(w.db, w.a, 't_weight', true), 'sharing is refused');
  const resent = await kilos(w, 'b', cursor);
  expectThat(
    resent.includes(61.5) && resent.includes(61),
    'older rows are not sent again when sharing starts',
  );
  const seen = await pull(w.db, w.b);
  expectThat(
    !seen.rows.some((r) => r.table === 't_prefs' && r.row.person_id === personA),
    'B sees A’s height',
  );
  const written = await push(w.db, w.b, [
    sent('t_weight', '10000000-0000-4000-8000-000000000001', { ...mine, person_id: personA }, ['kg']),
  ]);
  expectThat(written.rejected[0]?.code === '42501', 'B writes while A shares');

  await setShare(w.db, w.a, 't_weight', false);
  expectThat(!(await kilos(w, 'b')).includes(61.5), 'B still reads after sharing stopped');
  await stop();
  return wrong;
}

async function ratingsBelongToOne(w: World): Promise<string[]> {
  const wrong: string[] = [];
  const seen = await pull(w.db, w.b);
  if (!seen.rows.some((r) => r.table === 't_ratings')) wrong.push('B does not see the rating of A');
  const theirs = { person_id: personA, recipe_id: 'soup', value: -1 };
  const reply = await push(w.db, w.b, [
    sent('t_ratings', '10000000-0000-4000-8000-000000000004', theirs, ['rating'], stamp(Date.now())),
    sent('t_ratings', newId(), theirs, ['rating']),
  ]);
  if (reply.rows.length > 0 || reply.rejected.some((r) => r.code !== '42501')) wrong.push('B rates for A');
  const changed = await touched(
    (fn) => asUser(w.db, w.b, fn),
    w.db,
    'update public.t_ratings set value = -1, stamps = $1 where person_id = $2',
    [{ rating: stamp(Date.now(), 2), life: stamp() }, personA],
  );
  if (changed > 0) wrong.push('B updates A’s rating');
  return wrong;
}

// The tests -----------------------------------------------------------------------

describe('access', () => {
  it('gives strangers and other roles nothing, in every table', async () => {
    await withWorld(async (w) => expect(await strangersReachNothing(w)).toEqual([]));
  }, 60_000);

  it('lets both people of a household read and write its tables', async () => {
    await withWorld(async (w) => {
      for (const device of [w.a, w.b]) {
        const reply = await pull(w.db, device);
        const found = new Set(reply.rows.map((r) => r.table));
        for (const t of await registry(w.db)) {
          if (t.read_by === 'household') expect(found.has(t.name), t.name).toBe(true);
        }
      }
      const reply = await push(w.db, w.b, [sent('pots', newId(), { name: 'Red pot' }, ['name'])]);
      expect(reply).toMatchObject({ status: 'ok', rejected: [] });
    });
  });

  it('forgets the person with the transaction, on a reused connection', async () => {
    await withWorld(async (w) => {
      await pull(w.db, w.a);
      const [user] = await rows<{ id: string }>(
        w.db,
        "select id from private.accounts where name = 'person-a'",
      );
      await w.db.exec('set session authorization caveshop_app; begin; set local role authenticated');
      // Naming a user by hand is nobody either.
      await w.db.query("select set_config('caveshop.user', $1, true)", [user!.id]);
      const [seen] = await rows<{ n: number }>(w.db, 'select count(*)::int as n from public.people');
      await w.db.exec('rollback; set session authorization postgres');
      expect(seen!.n).toBe(0);
    });
  });

  it('claims once, and only an existing free person', async () => {
    await withWorld(async (w) => {
      expect(await claim(w.db, w.a, personB)).toBe(false);
      await own(w.db, 'update private.members set person_id = null');
      expect(await claim(w.db, w.a, newId())).toBe(false);
      expect(await claim(w.db, w.a, personA)).toBe(true);
      expect(await claim(w.db, w.b, personA)).toBe(false);
      expect(await claim(w.db, w.b, personB)).toBe(true);
    });
  });

  it('has a complete catalogue', async () => {
    await withWorld(async (w) => expect(await catalogue(w.db)).toEqual([]));
  });

  it('keeps weight private and shares it only on the owner’s word', async () => {
    await withWorld(async (w) => expect(await weightStaysPrivate(w)).toEqual([]));
  });

  it('lets both read ratings and only the owner write them', async () => {
    await withWorld(async (w) => expect(await ratingsBelongToOne(w)).toEqual([]));
  });
});

// Broken on purpose ---------------------------------------------------------------

const household = 'household_id = (select private.my_household())';

interface Broken {
  what: string;
  check: (w: World) => Promise<string[]>;
  break: (db: PGlite) => Promise<void>;
}

const sql = (statement: string) => (db: PGlite) => own(db, statement);
const inCatalogue = (w: World) => catalogue(w.db);

const BROKEN: Broken[] = [
  {
    what: 'row-level security off',
    check: strangersReachNothing,
    break: sql('alter table public.pots disable row level security'),
  },
  {
    what: 'a policy that says true',
    check: strangersReachNothing,
    break: sql('alter policy r on public.receipts using (true)'),
  },
  {
    what: 'an extra grant',
    check: strangersReachNothing,
    break: sql('grant truncate on public.pots to authenticated'),
  },
  {
    what: 'the network account not checked',
    check: strangersReachNothing,
    break: (db) =>
      breakFunction(db, 'private.current_user_id()', 'and a.network_hash = private.network_hash()', ''),
  },
  {
    what: 'expiry not checked',
    check: strangersReachNothing,
    break: (db) => breakFunction(db, 'private.current_user_id()', 'and s.expires_at > now()', ''),
  },
  {
    what: 'row-level security off, in the catalogue',
    check: inCatalogue,
    break: sql('alter table public.meals disable row level security'),
  },
  {
    what: 'a policy that says true, in the catalogue',
    check: inCatalogue,
    break: sql('alter policy u on public.pots using (true) with check (true)'),
  },
  {
    what: 'a grant to delete',
    check: inCatalogue,
    break: sql('grant delete on public.pots to authenticated'),
  },
  {
    what: 'a grant on one column',
    check: inCatalogue,
    break: sql('grant select (name) on public.pots to caveshop_app'),
  },
  {
    what: 'a function open to everyone',
    check: inCatalogue,
    break: sql('grant execute on function private.unclaim(text) to public'),
  },
  {
    what: 'the offer job’s function granted to the service',
    check: inCatalogue,
    break: sql('grant execute on function private.replace_offers(uuid, text, jsonb) to caveshop_app'),
  },
  {
    what: 'a definer function in public',
    check: inCatalogue,
    break: sql(
      "create function public.peek() returns int language sql security definer set search_path = '' as 'select 1'",
    ),
  },
  {
    what: 'a table created without register_table',
    check: inCatalogue,
    break: sql('create table public.extra (id uuid)'),
  },
  {
    what: 'a column added by hand',
    check: inCatalogue,
    break: sql('alter table public.pots add column colour text'),
  },
  {
    what: 'weight under the household rule',
    check: weightStaysPrivate,
    break: sql(`alter policy r on public.t_weight using (${household})`),
  },
  {
    what: 'a signal for the whole household',
    check: weightStaysPrivate,
    break: (db) =>
      breakFunction(
        db,
        'public.push(uuid,integer,json,uuid[])',
        "'person:' || (head ->> 'person_id')",
        "'household:' || h",
      ),
  },
  {
    what: 'sharing without sending the old rows again',
    check: weightStaysPrivate,
    break: (db) => breakFunction(db, 'private.set_share(text,boolean)', 'if turned_on then', 'if false then'),
  },
  {
    what: 'ratings writable by both',
    check: ratingsBelongToOne,
    break: sql(
      `alter policy i on public.t_ratings with check (${household});
       alter policy u on public.t_ratings using (${household}) with check (${household})`,
    ),
  },
];

describe('the checks fail against a broken version', () => {
  it.each(BROKEN)(
    '$what',
    async (broken) => {
      await withWorld(async (w) => {
        await broken.break(w.db);
        expect(await broken.check(w)).not.toEqual([]);
      });
    },
    60_000,
  );
});
