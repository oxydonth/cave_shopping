-- Roles and schemas. Run once per database by a superuser, before the first
-- migration; every migration then runs as caveshop_owner. Not a migration itself,
-- hence no time in the name. No passwords here: `caveshop init` sets them.

do $$
declare wanted record;
begin
  for wanted in
    select * from (values
      ('caveshop_owner', 'login noinherit'),
      ('authenticated', 'nologin noinherit'),
      ('caveshop_app', 'login noinherit'),
      ('caveshop_offers', 'login noinherit'),
      ('caveshop_backup', 'login bypassrls')
    ) as r(name, options)
  loop
    begin
      if not exists (select from pg_catalog.pg_roles where rolname = wanted.name) then
        execute format('create role %I nosuperuser nocreatedb nocreaterole %s', wanted.name, wanted.options);
      end if;
    exception when duplicate_object or unique_violation then
      null; -- created at the same moment for another database
    end;
  end loop;
end $$;

-- The service holds no rights of its own: it must become `authenticated`.
grant authenticated to caveshop_app with inherit false, set true;
-- Backups read everything and write nothing.
grant pg_read_all_data to caveshop_backup with inherit true;

revoke all on schema public from public;
alter schema public owner to caveshop_owner;
create schema private authorization caveshop_owner;
