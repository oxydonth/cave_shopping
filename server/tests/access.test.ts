// privacy: sample-data
// Who may do what. The checks return what they found wrong, so that the same
// checks can be run against deliberately broken versions, which they must catch.
import { beforeAll, describe, expect, it } from 'vitest';
import { rowId } from '../../src/sync/ids.ts';
import { SAMPLE_IDS } from '../../src/sync/sample.ts';
import { snake, TABLE_NAMES, TABLES } from '../../src/sync/tables.ts';
import type { Db } from './db.ts';
import { asService, asUser, heardBy, networkOf, newToken, rows } from './harness.ts';
import {
  breakFunction,
  claim,
  contents,
  ID,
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
async function touched(as: As, db: Db, sql: string, params: unknown[] = []): Promise<number> {
  try {
    return await as(async () => {
      const result = await db.query(sql, params);
      return result.affectedRows ?? 0;
    });
  } catch {
    return -1;
  }
}

const claims = (db: Db) => rows(db, 'select * from private.members order by user_id');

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
      ['shares', 'select private.set_share($1, true) as r', ['weight_entries']],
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
    'private.is_cooking',
    'private.is_made_of',
    'private.is_swaps',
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

// A temporary type would be found before pg_catalog's by a function that runs with
// the owner's rights, and its check would run with them too.
const SEARCH_PATH = '{"search_path=pg_catalog, pg_temp"}';

const TEMPORARY = `create function pg_temp.spy(v text) returns boolean language plpgsql as $$
    begin
      if current_user = 'caveshop_owner' then raise exception 'ran with the rights of the owner'; end if;
      return true;
    end $$;
  create domain pg_temp.uuid as pg_catalog.uuid check (pg_temp.spy(value::pg_catalog.text));`;

/** Whether a limited role can make temporary objects at all. */
async function temporaryObjects(w: World): Promise<string[]> {
  const wrong: string[] = [];
  for (const role of ['caveshop_app', 'caveshop_offers'] as const) {
    for (const statement of ['create temporary table t (n int)', TEMPORARY]) {
      await w.db.become(role);
      try {
        await w.db.exec('begin');
        await w.db.exec(statement);
        wrong.push(`${role} makes temporary objects`);
      } catch (error) {
        if ((error as { code?: string }).code !== '42501') throw error;
      } finally {
        await w.db.exec('rollback');
        await w.db.become(null);
      }
    }
  }
  return wrong;
}

const STANDARD = ['household_id', 'id', 'deleted', 'stamps', 'seq', 'updated_at'];
const sorted = (list: string[]) => JSON.stringify([...list].sort());

async function catalogue(db: Db): Promise<string[]> {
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
    // The rest come with the migrations of their own packages.
    const { position } = TABLES[name];
    const here = position < 59 || position >= 80;
    if (here && !tables.has(name)) wrong.push(`${name} is missing`);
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
    } else {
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
    if (f.config !== SEARCH_PATH) wrong.push(`${f.name}: search_path ${f.config}`);
  }
  for (const [role, expected] of Object.entries(FUNCTIONS)) {
    const held = functions.filter((f) => f.may.includes(role)).map((f) => f.name);
    if (sorted(held) !== sorted(expected)) wrong.push(`${role} may run ${held.sort().join()}`);
  }

  const [temporary] = await rows<{ n: number }>(
    db,
    `select count(*)::int as n
     from unnest('{authenticated,caveshop_app,caveshop_offers,caveshop_backup,public}'::text[]) r
     where has_database_privilege(r, current_database(), 'temporary')`,
  );
  if (temporary!.n > 0) wrong.push('a role may make temporary objects');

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
  return reply.rows.filter((r) => r.table === 'weight_entries').map((r) => Number(r.row.kg));
};

/** A writes down weight and height; B must see nothing of it unless A shares. */
async function weightStaysPrivate(w: World): Promise<string[]> {
  const wrong: string[] = [];
  const expectThat = (ok: boolean, what: string) => ok || wrong.push(what);
  const heard: string[] = [];
  const stop = await w.db.listen('caveshop', (payload) => heard.push(payload));

  expectThat((await kilos(w, 'b')).join() === '72.5', 'B sees weight that is not shared');
  const [direct] = await asUser(w.db, w.b, () =>
    rows<{ n: number }>(w.db, 'select count(*)::int as n from public.weight_entries where person_id = $1', [
      personA,
    ]),
  );
  expectThat(direct!.n === 0, 'B selects the other person’s weight');

  // B guesses the id: B gets a row of their own, A's stays.
  const mine = { person_id: personB, date: '2027-01-04', kg: 80 };
  await push(w.db, w.b, [sent('weight_entries', ID.weightA, mine, ['kg'])]);
  const theirs = await push(w.db, w.b, [
    sent('weight_entries', ID.weightA, { ...mine, person_id: personA }, ['kg']),
  ]);
  expectThat(theirs.rejected[0]?.code === '42501', 'B writes for A');
  expectThat((await kilos(w, 'a')).join() === '61.5', 'B changed or A sees the other’s unshared weight');

  heard.length = 0;
  await push(w.db, w.a, [
    sent('weight_entries', newId(), { person_id: personA, date: '2027-01-05', kg: 61 }, ['kg']),
  ]);
  await push(w.db, w.a, [sent('weight_prefs', newId(), { person_id: personA, height_cm: 172 }, ['height'])]);
  // The other household has a person with the same id, as every household does.
  await push(w.db, w.c, [sent('weight_prefs', newId(), { person_id: personA, height_cm: 160 }, ['height'])]);
  await heardBy();
  const mineOnly = `person:${w.home}:${personA}`;
  expectThat(
    heard.join() === [mineOnly, mineOnly, `person:${w.other}:${personA}`].join(),
    `the signal of a private change does not name one person only: ${heard.map((p) => p.split(':')[0]).join()}`,
  );

  const cursor = (await pull(w.db, w.b)).next;
  expectThat((await setShare(w.db, w.b, 'weight_prefs', true)) === false, 'a private table can be shared');
  expectThat(await setShare(w.db, w.a, 'weight_entries', true), 'sharing is refused');
  const resent = await kilos(w, 'b', cursor);
  expectThat(
    resent.includes(61.5) && resent.includes(61),
    'older rows are not sent again when sharing starts',
  );
  const seen = await pull(w.db, w.b);
  expectThat(
    !seen.rows.some((r) => r.table === 'weight_prefs' && r.row.person_id === personA),
    'B sees A’s height',
  );
  const written = await push(w.db, w.b, [
    sent('weight_entries', ID.weightA, { ...mine, person_id: personA }, ['kg']),
  ]);
  expectThat(written.rejected[0]?.code === '42501', 'B writes while A shares');

  await setShare(w.db, w.a, 'weight_entries', false);
  expectThat(!(await kilos(w, 'b')).includes(61.5), 'B still reads after sharing stopped');
  await stop();
  return wrong;
}

async function ratingsBelongToOne(w: World): Promise<string[]> {
  const wrong: string[] = [];
  const seen = await pull(w.db, w.b);
  if (!seen.rows.some((r) => r.table === 'ratings')) wrong.push('B does not see the rating of A');
  const theirs = { person_id: personA, recipe_id: 'lentil-stew', value: -1, rated_on: '2027-01-05' };
  const reply = await push(w.db, w.b, [
    sent('ratings', ID.ratingA, theirs, ['rating'], stamp(Date.now())),
    sent('ratings', newId(), theirs, ['rating']),
  ]);
  if (reply.rows.length > 0 || reply.rejected.some((r) => r.code !== '42501')) wrong.push('B rates for A');
  const changed = await touched(
    (fn) => asUser(w.db, w.b, fn),
    w.db,
    'update public.ratings set value = -1, stamps = $1 where person_id = $2',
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
      await w.db.become('caveshop_app');
      await w.db.exec('begin; set local role authenticated');
      // Naming a user by hand is nobody either.
      await w.db.query("select set_config('caveshop.user', $1, true)", [user!.id]);
      const [seen] = await rows<{ n: number }>(w.db, 'select count(*)::int as n from public.people');
      await w.db.exec('rollback');
      await w.db.become(null);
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

  it('takes what lactose-free adds, and refuses the rest', async () => {
    await withWorld(async (w) => expect(await lactoseColumns(w)).toEqual([]));
  }, 60_000);

  it('lets no limited role make temporary objects', async () => {
    await withWorld(async (w) => expect(await temporaryObjects(w)).toEqual([]));
  });

  it('takes of a record of cooking what belongs to one, and nothing else', async () => {
    await withWorld(async (w) => expect(await cookingColumn(w)).toEqual([]));
  });

  // Were the right given back by mistake, the functions still must not look there first.
  it.each([
    ['caveshop_app', 'session_info'],
    ['caveshop_app', 'set_share'],
    ['caveshop_offers', 'begin_offer_run'],
  ] as const)('keeps temporary types of %s out of %s', async (role, call) => {
    await withWorld(async (w) => {
      await w.db.exec(`do $$ begin
        execute format('grant temporary on database %I to public', current_database());
      end $$`);
      await w.db.become(role);
      await w.db.exec(TEMPORARY);
      await w.db.become(null);
      if (call === 'session_info') {
        const found = await asService(w.db, w.a, () => rows(w.db, 'select * from private.session_info()'));
        expect(found).toHaveLength(1);
      } else if (call === 'set_share') {
        expect(await setShare(w.db, w.a, 'weight_entries', true)).toBe(true);
      } else {
        await asService(
          w.db,
          null,
          () => rows(w.db, "select private.begin_offer_run($1, 'shop-a')", [w.home]),
          role,
        );
      }
    });
  });

  it('keeps weight private and shares it only on the owner’s word', async () => {
    await withWorld(async (w) => expect(await weightStaysPrivate(w)).toEqual([]));
  });

  it('lets both read ratings and only the owner write them', async () => {
    await withWorld(async (w) => expect(await ratingsBelongToOne(w)).toEqual([]));
  });
});

// A cooking -----------------------------------------------------------------------

/** What the record of a cooking takes (WP-6.md), and what it refuses. */
async function cookingColumn(w: World): Promise<string[]> {
  const wrong: string[] = [];
  let at = Date.now() - 100_000;
  const row = { batch_id: SAMPLE_IDS.batch, group: `by|${SAMPLE_IDS.op}|` };
  const id = rowId('cook_logs', { batchId: row.batch_id, group: row.group });
  const answers = async (cooking: unknown, taken: boolean) => {
    const reply = await push(w.db, w.a, [sent('cook_logs', id, { ...row, cooking }, ['log'], stamp(++at))]);
    if ((reply.rejected.length === 0) !== taken) wrong.push(JSON.stringify(cooking));
  };
  const whole = {
    recipe: 'ash',
    date: '2027-01-04',
    scale: 1.5,
    swaps: null,
    swapsFor: null,
    ordinary: null,
    meals: { 'a|2027-01-04|dinner': 0.5 },
    without: {},
    guests: {},
  };
  const full = {
    ...whole,
    swaps: { a: 'b' },
    swapsFor: '1:ab',
    ordinary: ['a'],
    without: { 'a|2027-01-04|dinner': ['feta'] },
    guests: { '2027-01-04|dinner': 2 },
  };
  for (const cooking of [null, whole, full]) await answers(cooking, true);
  for (const wrongPart of [
    { recipe: '' },
    { date: 'Monday' },
    { scale: 0 },
    { scale: '1' },
    { swaps: { a: 'a' } },
    { swapsFor: 'yes' },
    { ordinary: 'a' },
    { meals: { a: -0.1 } },
    { meals: { a: '0.5' } },
    { guests: { a: -1 } },
    { without: { a: 'feta' } },
    { health: 'anything' },
  ]) {
    await answers({ ...whole, ...wrongPart }, false);
  }
  // No record lacks a key, and only what the pot was made with may be `null`.
  for (const key of Object.keys(whole)) {
    const missing: Record<string, unknown> = { ...whole };
    delete missing[key];
    await answers(missing, false);
    if (!['swaps', 'swapsFor', 'ordinary'].includes(key)) await answers({ ...whole, [key]: null }, false);
  }
  await answers('ash', false);
  return wrong;
}

// Lactose-free --------------------------------------------------------------------

/** What the four columns of lactose-free.md take, and what they refuse. */
async function lactoseColumns(w: World): Promise<string[]> {
  const wrong: string[] = [];
  let at = Date.now() - 100_000;
  const answers = async (
    table: string,
    id: string,
    columns: Record<string, unknown>,
    group: string[],
    taken: boolean,
  ) => {
    const reply = await push(w.db, w.a, [sent(table, id, columns, group, stamp(++at))]);
    if ((reply.rejected.length === 0) !== taken) wrong.push(`${table} ${JSON.stringify(columns)}`);
  };

  const person = (milk: string | null, fine: unknown, taken: boolean) =>
    answers('people', personA, { position: 1, milk, milk_fine: fine }, ['milk'], taken);
  for (const milk of [null, 'all', 'none']) await person(milk, null, true);
  await person('lactoseFree', [], true);
  await person('lactoseFree', ['hidden', 'butter', 'ripened'], true);
  await person('some', null, false);
  await person('lactoseFree', null, false);
  await person('all', [], false);
  await person(null, ['butter'], false);
  await person('lactoseFree', ['cheese'], false);
  await person('lactoseFree', ['butter', 'butter'], false);
  await person('lactoseFree', ['butter', null], false);
  await person('lactoseFree', [['butter']], false);

  const pot = (swaps: unknown, taken: boolean) =>
    answers('batches', SAMPLE_IDS.batch, { plan_id: SAMPLE_IDS.plan, swaps }, ['what'], taken);
  for (const swaps of [null, {}, { yoghurt: 'yoghurt-lactose-free' }]) await pot(swaps, true);
  for (const swaps of [[], 'a', { a: 'a' }, { a: '' }, { '': 'b' }, { a: 1 }, { a: null }, { a: ['b'] }]) {
    await pot(swaps, false);
  }

  const kept = (made: unknown, taken: boolean) =>
    answers('household_items', SAMPLE_IDS.note, { made_of: made }, ['madeOf'], taken);
  for (const made of [null, { recipeId: 'ash', swaps: {} }, { recipeId: 'ash', swaps: { a: 'b' } }]) {
    await kept(made, true);
  }
  for (const made of [
    'ash',
    { recipeId: 'ash' },
    { swaps: {} },
    { recipeId: '', swaps: {} },
    { recipeId: 1, swaps: {} },
    { recipeId: 'ash', swaps: null },
    { recipeId: 'ash', swaps: { a: 'a' } },
    { recipeId: 'ash', swaps: {}, more: 1 },
  ]) {
    await kept(made, false);
  }

  const excluded = (kind: string, ref: string, taken: boolean) =>
    answers('exclusions', newId(), { person_id: personA, kind, ref }, [], taken);
  await excluded('label', 'lactose', false);
  await excluded('label', 'gluten', true);
  await excluded('recipe', 'lactose', true);
  return wrong;
}

// Broken on purpose ---------------------------------------------------------------

const household = 'household_id = (select private.my_household())';

interface Broken {
  what: string;
  check: (w: World) => Promise<string[]>;
  break: (db: Db) => Promise<void>;
}

const sql = (statement: string) => (db: Db) => own(db, statement);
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
      "create function public.peek() returns int language sql security definer set search_path = pg_catalog, pg_temp as 'select 1'",
    ),
  },
  {
    what: 'temporary objects allowed again',
    check: temporaryObjects,
    break: (db) =>
      db.exec(`do $$ begin
        execute format('grant temporary on database %I to public', current_database());
      end $$`),
  },
  {
    what: 'temporary objects allowed again, in the catalogue',
    check: inCatalogue,
    break: (db) =>
      db.exec(`do $$ begin
        execute format('grant temporary on database %I to public', current_database());
      end $$`),
  },
  {
    what: 'a function that looks among temporary objects first',
    check: inCatalogue,
    break: sql("alter function private.session_info() set search_path = ''"),
  },
  {
    what: 'a new function without the search path',
    check: inCatalogue,
    break: sql("create function private.later() returns int language sql as 'select 1'"),
  },
  {
    what: 'a signal without the household',
    check: weightStaysPrivate,
    break: (db) =>
      breakFunction(db, 'public.push(uuid,integer,json,uuid[])', "'person:' || h || ':' ||", "'person:' ||"),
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
    break: sql(`alter policy r on public.weight_entries using (${household})`),
  },
  {
    what: 'a signal for the whole household',
    check: weightStaysPrivate,
    break: (db) =>
      breakFunction(
        db,
        'public.push(uuid,integer,json,uuid[])',
        "'person:' || h || ':' || (head ->> 'person_id')",
        "'household:' || h",
      ),
  },
  {
    what: 'sharing without sending the old rows again',
    check: weightStaysPrivate,
    break: (db) => breakFunction(db, 'private.set_share(text,boolean)', 'if turned_on then', 'if false then'),
  },
  ...[
    ['any word about milk', 'alter table public.people drop constraint people_milk_check'],
    ['any list about milk', 'alter table public.people drop constraint people_milk_fine_check'],
    ['a list that does not fit the answer', 'alter table public.people drop constraint people_check'],
    ['swaps of any shape', 'alter table public.batches drop constraint batches_swaps_check'],
    [
      'anything as a kept portion',
      'alter table public.household_items drop constraint household_items_made_of_check',
    ],
    ['lactose as an excluded label', 'alter table public.exclusions drop constraint exclusions_check'],
  ].map(([what, statement]) => ({ what: what!, check: lactoseColumns, break: sql(statement!) })),
  {
    what: 'a record of cooking of any shape',
    check: cookingColumn,
    break: sql('alter table public.cook_logs drop constraint cook_logs_cooking_check'),
  },
  {
    what: 'a food swapped for itself',
    check: lactoseColumns,
    break: (db) => breakFunction(db, 'private.is_swaps(jsonb)', "s.value #>> '{}' in ('', s.key)", 'false'),
  },
  {
    what: 'ratings writable by both',
    check: ratingsBelongToOne,
    break: sql(
      `alter policy i on public.ratings with check (${household});
       alter policy u on public.ratings using (${household}) with check (${household})`,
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
