do $$
declare
  v_field record;
  v_resolved record;
  v_column text;
  v_data_type text;
  v_column_default text;
  v_is_nullable text;
  v_existing_columns text;
  v_is_new boolean;
  v_column_count integer;
  v_id_column text;
  v_user_column text;
  v_active_column text;
  v_id_default text;
  v_id_has_pk boolean;
  v_has_any_pk boolean;
  v_has_fk boolean;
  v_constraint_name_exists boolean;
  v_total bigint;
  v_distinct bigint;
  v_nulls bigint;
  v_orphans bigint;
  v_duplicate_active_groups bigint;
  v_attnum smallint;
  v_index_exists boolean;
  v_index_name_exists boolean;
begin
  if to_regclass('public.resumes') is null then
    raise exception 'public.resumes does not exist. This migration will not recreate it.';
  end if;

  create temp table resume_migration_fields on commit drop (
    logical_name text primary key,
    candidates text[] not null,
    canonical_name text not null,
    expected_types text[] not null,
    add_sql text not null,
    ordinal integer not null
  );

  create temp table resume_migration_resolved on commit drop (
    logical_name text primary key,
    canonical_name text not null,
    column_name text not null,
    data_type text,
    column_default text,
    is_nullable text,
    is_new boolean not null
  );

  insert into resume_migration_fields (
    logical_name,
    candidates,
    canonical_name,
    expected_types,
    add_sql,
    ordinal
  )
  values
    ('id', array['id'], 'id', array['uuid'], 'uuid default gen_random_uuid()', 1),
    ('userId', array['user_id', 'candidate_id', 'owner_id', 'auth_user_id'], 'user_id', array['uuid'], 'uuid', 2),
    ('storagePath', array['storage_path', 'file_path', 'object_path', 'path'], 'storage_path', array['text', 'character varying', 'character'], 'text', 3),
    ('fileName', array['file_name', 'filename', 'name'], 'file_name', array['text', 'character varying', 'character'], 'text', 4),
    ('originalFileName', array['original_file_name', 'original_filename'], 'original_file_name', array['text', 'character varying', 'character'], 'text', 5),
    ('fileSize', array['file_size_bytes', 'file_size', 'size_bytes', 'size'], 'file_size_bytes', array['bigint', 'integer', 'smallint', 'numeric'], 'bigint', 6),
    ('mimeType', array['mime_type', 'content_type', 'file_type'], 'mime_type', array['text', 'character varying', 'character'], 'text', 7),
    ('status', array['status', 'upload_status'], 'status', array['text', 'character varying', 'character'], 'text default ''uploaded''', 8),
    ('isActive', array['is_active', 'active'], 'is_active', array['boolean'], 'boolean default true', 9),
    ('bucket', array['storage_bucket', 'bucket', 'bucket_name'], 'storage_bucket', array['text', 'character varying', 'character'], 'text', 10),
    ('uploadedAt', array['uploaded_at', 'created_at'], 'uploaded_at', array['timestamp with time zone', 'timestamp without time zone'], 'timestamptz default now()', 11);

  for v_field in select * from resume_migration_fields order by ordinal loop
    select
      c.column_name::text,
      c.data_type::text,
      c.column_default::text,
      c.is_nullable::text,
      string_agg(c.column_name::text, ', ' order by array_position(v_field.candidates, c.column_name::text))
    into
      v_column,
      v_data_type,
      v_column_default,
      v_is_nullable,
      v_existing_columns
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'resumes'
      and c.column_name::text = any(v_field.candidates);

    select count(*)
    into v_column_count
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'resumes'
      and c.column_name::text = any(v_field.candidates);

    if v_column_count > 1 then
      raise notice 'MULTIPLE COLUMNS: % has existing candidates: %. resumeStorageService will use %.', v_field.logical_name, v_existing_columns, v_column;
    end if;

    v_is_new := v_column is null;

    if v_is_new then
      v_column := v_field.canonical_name;
      v_data_type := null;
      v_column_default := null;
      v_is_nullable := 'YES';
    end if;

    insert into resume_migration_resolved (
      logical_name,
      canonical_name,
      column_name,
      data_type,
      column_default,
      is_nullable,
      is_new
    )
    values (
      v_field.logical_name,
      v_field.canonical_name,
      v_column,
      v_data_type,
      v_column_default,
      v_is_nullable,
      v_is_new
    );
  end loop;

  for v_resolved in
    select r.*, f.expected_types
    from resume_migration_resolved r
    join resume_migration_fields f on f.logical_name = r.logical_name
    where r.is_new = false
  loop
    if not (v_resolved.data_type = any(v_resolved.expected_types)) then
      raise exception 'TYPE MISMATCH: public.resumes.% exists as % but resumeStorageService expects one of: %.', v_resolved.column_name, v_resolved.data_type, array_to_string(v_resolved.expected_types, ', ');
    end if;
  end loop;

  for v_field in select * from resume_migration_fields order by ordinal loop
    select r.is_new into v_is_new
    from resume_migration_resolved r
    where r.logical_name = v_field.logical_name;

    if v_is_new then
      execute format('alter table public.resumes add column %I %s', v_field.canonical_name, v_field.add_sql);
      raise notice 'ADDED COLUMN: public.resumes.% (%)', v_field.canonical_name, v_field.add_sql;
    end if;
  end loop;

  select column_name into v_id_column from resume_migration_resolved where logical_name = 'id';
  select column_name into v_user_column from resume_migration_resolved where logical_name = 'userId';
  select column_name into v_active_column from resume_migration_resolved where logical_name = 'isActive';

  select c.column_default::text
  into v_id_default
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name = 'resumes'
    and c.column_name::text = v_id_column;

  if v_id_default is null or (
    lower(v_id_default) not like '%gen_random_uuid%'
    and lower(v_id_default) not like '%uuid_generate_v4%'
  ) then
    raise notice 'CHECK ID DEFAULT: public.resumes.% has no UUID-generating default (current default: %).', v_id_column, coalesce(v_id_default, 'none');
  end if;

  select exists (
    select 1
    from pg_index i
    where i.indrelid = 'public.resumes'::regclass
      and i.indisprimary
      and exists (
        select 1
        from pg_attribute a
        where a.attrelid = i.indrelid
          and a.attnum = any(i.indkey)
          and a.attname = v_id_column
      )
  ) into v_id_has_pk;

  if v_id_has_pk then
    raise notice 'OK ID PRIMARY KEY: public.resumes.% is part of the primary key.', v_id_column;
  else
    raise notice 'CHECK ID PRIMARY KEY: public.resumes.% is not part of the primary key.', v_id_column;

    select exists (
      select 1
      from pg_index i
      where i.indrelid = 'public.resumes'::regclass
        and i.indisprimary
    ) into v_has_any_pk;

    select exists (
      select 1
      from pg_constraint c
      where c.conrelid = 'public.resumes'::regclass
        and c.conname = 'resumes_pkey'
    ) into v_constraint_name_exists;

    execute format(
      'select count(*), count(distinct %I), count(*) filter (where %I is null) from public.resumes',
      v_id_column,
      v_id_column
    ) into v_total, v_distinct, v_nulls;

    if v_has_any_pk then
      raise notice 'SKIPPED PRIMARY KEY: public.resumes already has a primary key on another column. Manual review required.';
    elsif v_constraint_name_exists then
      raise notice 'SKIPPED PRIMARY KEY: constraint name resumes_pkey already exists. Manual review required.';
    elsif v_total = 0 or (v_nulls = 0 and v_distinct = v_total) then
      execute format('alter table public.resumes add constraint resumes_pkey primary key (%I)', v_id_column);
      raise notice 'ADDED PRIMARY KEY: public.resumes.%', v_id_column;
    else
      raise notice 'SKIPPED PRIMARY KEY: public.resumes.% has null or duplicate values. Manual review required.', v_id_column;
    end if;
  end if;

  if to_regclass('auth.users') is null then
    raise notice 'CHECK USER FK: auth.users is not available in this database. Manual review required.';
  else
    select exists (
      select 1
      from pg_constraint c
      where c.conrelid = 'public.resumes'::regclass
        and c.contype = 'f'
        and c.confrelid = 'auth.users'::regclass
        and c.conkey = array[(
          select a.attnum
          from pg_attribute a
          where a.attrelid = 'public.resumes'::regclass
            and a.attname = v_user_column
        )]::smallint[]
        and exists (
          select 1
          from unnest(c.confkey) as k(attnum)
          join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.attnum
          where a.attname = 'id'
        )
    ) into v_has_fk;

    if v_has_fk then
      raise notice 'OK USER FK: public.resumes.% references auth.users(id).', v_user_column;
    else
      execute format(
        'select count(*) from public.resumes r where r.%I is not null and not exists (select 1 from auth.users u where u.id = r.%I)',
        v_user_column,
        v_user_column
      ) into v_orphans;

      select exists (
        select 1
        from pg_constraint c
        where c.conrelid = 'public.resumes'::regclass
          and c.conname = 'resumes_user_id_fkey'
      ) into v_constraint_name_exists;

      if v_orphans = 0 and not v_constraint_name_exists then
        execute format('alter table public.resumes add constraint resumes_user_id_fkey foreign key (%I) references auth.users(id) on delete cascade', v_user_column);
        raise notice 'ADDED USER FK: public.resumes.% references auth.users(id).', v_user_column;
      elsif v_constraint_name_exists then
        raise notice 'SKIPPED USER FK: constraint name resumes_user_id_fkey already exists. Manual review required.';
      else
        raise notice 'SKIPPED USER FK: public.resumes.% has % orphaned values. Manual review required.', v_user_column, v_orphans;
      end if;
    end if;
  end if;

  select a.attnum
  into v_attnum
  from pg_attribute a
  where a.attrelid = 'public.resumes'::regclass
    and a.attname = v_user_column;

  select exists (
    select 1
    from pg_index i
    where i.indrelid = 'public.resumes'::regclass
      and i.indkey[0] = v_attnum
  ) into v_index_exists;

  select exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'resumes_user_id_idx'
  ) into v_index_name_exists;

  if v_index_exists then
    raise notice 'OK INDEX: an index already starts with public.resumes.%.', v_user_column;
  elsif v_index_name_exists then
    raise notice 'SKIPPED INDEX: resumes_user_id_idx already exists on another column. Manual review required.';
  else
    execute format('create index resumes_user_id_idx on public.resumes (%I)', v_user_column);
    raise notice 'ADDED INDEX: resumes_user_id_idx on public.resumes.%', v_user_column;
  end if;

  execute format(
    'select count(*) from (select %I from public.resumes where %I = true group by %I having count(*) > 1) d',
    v_user_column,
    v_active_column,
    v_user_column
  ) into v_duplicate_active_groups;

  if v_duplicate_active_groups > 0 then
    raise notice 'CHECK ACTIVE DUPLICATES: % user groups have more than one active resume. No unique active-resume index was added.', v_duplicate_active_groups;
  else
    raise notice 'OK ACTIVE DUPLICATES: no users have more than one active resume. No unique active-resume index was added.';
  end if;

  select a.attnum
  into v_attnum
  from pg_attribute a
  where a.attrelid = 'public.resumes'::regclass
    and a.attname = v_active_column;

  select exists (
    select 1
    from pg_index i
    where i.indrelid = 'public.resumes'::regclass
      and i.indkey[0] = v_attnum
  ) into v_index_exists;

  select exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'resumes_is_active_idx'
  ) into v_index_name_exists;

  if v_index_exists then
    raise notice 'OK INDEX: an index already starts with public.resumes.%.', v_active_column;
  elsif v_index_name_exists then
    raise notice 'SKIPPED INDEX: resumes_is_active_idx already exists on another column. Manual review required.';
  else
    execute format('create index resumes_is_active_idx on public.resumes (%I)', v_active_column);
    raise notice 'ADDED INDEX: resumes_is_active_idx on public.resumes.%', v_active_column;
  end if;

  raise notice 'COMPLETE: additive resume schema migration finished without recreating or dropping public.resumes.';
end $$;
