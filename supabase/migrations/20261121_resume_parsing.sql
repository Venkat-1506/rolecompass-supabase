do $$
declare
  v_status text;
  v_parsed_at text;
  v_extracted_data text;
  v_parse_error text;
  v_data_type text;
  v_invalid bigint;
  v_attnum smallint;
  v_index_exists boolean;
  v_index_name_exists boolean;
begin
  if to_regclass('public.resumes') is null then
    raise exception 'public.resumes does not exist. This migration will not recreate it.';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resumes'
      and column_name = 'parse_status'
  ) then
    execute 'alter table public.resumes add column parse_status text not null default ''pending''';
    raise notice 'ADDED COLUMN: public.resumes.parse_status';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resumes'
      and column_name = 'parsed_at'
  ) then
    execute 'alter table public.resumes add column parsed_at timestamptz';
    raise notice 'ADDED COLUMN: public.resumes.parsed_at';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resumes'
      and column_name = 'extracted_data'
  ) then
    execute 'alter table public.resumes add column extracted_data jsonb';
    raise notice 'ADDED COLUMN: public.resumes.extracted_data';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resumes'
      and column_name = 'parse_error'
  ) then
    execute 'alter table public.resumes add column parse_error text';
    raise notice 'ADDED COLUMN: public.resumes.parse_error';
  end if;

  for v_status, v_data_type in
    select column_name::text, data_type::text
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resumes'
      and column_name = 'parse_status'
  loop
    if v_data_type not in ('text', 'character varying', 'character') then
      raise exception 'TYPE MISMATCH: public.resumes.parse_status is %, expected text-like type.', v_data_type;
    end if;
  end loop;

  for v_parsed_at, v_data_type in
    select column_name::text, data_type::text
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resumes'
      and column_name = 'parsed_at'
  loop
    if v_data_type not in ('timestamp with time zone', 'timestamp without time zone') then
      raise exception 'TYPE MISMATCH: public.resumes.parsed_at is %, expected timestamp type.', v_data_type;
    end if;
  end loop;

  for v_extracted_data, v_data_type in
    select column_name::text, data_type::text
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resumes'
      and column_name = 'extracted_data'
  loop
    if v_data_type <> 'jsonb' then
      raise exception 'TYPE MISMATCH: public.resumes.extracted_data is %, expected jsonb.', v_data_type;
    end if;
  end loop;

  for v_parse_error, v_data_type in
    select column_name::text, data_type::text
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'resumes'
      and column_name = 'parse_error'
  loop
    if v_data_type not in ('text', 'character varying', 'character') then
      raise exception 'TYPE MISMATCH: public.resumes.parse_error is %, expected text-like type.', v_data_type;
    end if;
  end loop;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.resumes'::regclass
      and conname = 'resumes_parse_status_check'
  ) then
    execute format(
      'select count(*) from public.resumes where %I is not null and %I not in (''pending'', ''processing'', ''parsed'', ''failed'')',
      v_status,
      v_status
    ) into v_invalid;

    if v_invalid = 0 then
      execute format(
        'alter table public.resumes add constraint resumes_parse_status_check check (%I in (''pending'', ''processing'', ''parsed'', ''failed''))',
        v_status
      );
      raise notice 'ADDED CONSTRAINT: resumes_parse_status_check';
    else
      raise notice 'SKIPPED CONSTRAINT: resumes_parse_status_check because % rows contain other values.', v_invalid;
    end if;
  end if;

  select a.attnum
  into v_attnum
  from pg_attribute a
  where a.attrelid = 'public.resumes'::regclass
    and a.attname = v_status;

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
      and c.relname = 'resumes_parse_status_idx'
  ) into v_index_name_exists;

  if not v_index_exists and not v_index_name_exists then
    execute format('create index resumes_parse_status_idx on public.resumes (%I)', v_status);
    raise notice 'ADDED INDEX: resumes_parse_status_idx';
  end if;

  raise notice 'COMPLETE: additive resume parsing migration finished without recreating or dropping public.resumes.';
end $$;
