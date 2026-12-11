-- 质量问题记录的供应商链接
-- 2026-12-11 第二轮优化：只新增一张表和五个函数，不改动任何现有表或策略。
-- 设计：
--   1. quality_case_shares 开启行级权限但不设任何策略，任何身份都不能直接读写，只能通过下面的函数访问。
--   2. 链接里的随机串（token）由前端生成，至少 20 位；访问码 6 位，由服务端加密保存，不保存明文。
--   3. 打开链接和提交内容都必须由服务端核对访问码；累计输错 5 次锁定 5 分钟。
--   4. 供应商能看到的问题信息在生成链接时由记录本人确定，存在 snapshot 里；供应商提交的内容存在 supplier_data 里，
--           只允许四个方面的五个字段。
--   5. 作废和查看自己的链接，只凭记录本人的成员编号（与系统其他部分的做法一致）。

create extension if not exists pgcrypto with schema extensions;

create table if not exists quality_case_shares (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  access_hash text not null,
  owner_id text not null,
  team_id text not null default '',
  note_id text not null,
  case_no text not null default '',
  supplier_name text not null default '',
  snapshot jsonb not null default '{}'::jsonb,
  supplier_data jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  failed_count integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists quality_case_shares_owner_idx on quality_case_shares(owner_id, note_id);

alter table quality_case_shares enable row level security;

-- 生成链接（记录本人使用）
create or replace function qcs_create(
  p_token text, p_access_code text, p_owner_id text, p_team_id text,
  p_note_id text, p_case_no text, p_supplier_name text, p_snapshot json, p_expires_at timestamptz
) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  s jsonb; p jsonb; v_photos jsonb := '[]'::jsonb; n integer := 0; v_clean jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9]{20,64}$' then
    return json_build_object('ok', false, 'error', 'bad_token');
  end if;
  if p_access_code is null or upper(p_access_code) !~ '^[A-Z0-9]{6}$' then
    return json_build_object('ok', false, 'error', 'bad_code');
  end if;
  if not exists (select 1 from members where id = p_owner_id) then
    return json_build_object('ok', false, 'error', 'no_owner');
  end if;
  if p_note_id is null or p_note_id = '' then
    return json_build_object('ok', false, 'error', 'no_note');
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '90 days' then
    return json_build_object('ok', false, 'error', 'bad_expiry');
  end if;
  if exists (select 1 from quality_case_shares where token = p_token) then
    return json_build_object('ok', false, 'error', 'duplicate');
  end if;
  -- 供应商能看到的内容由服务端按固定清单重新组装：只保留允许的字段，文字限长，照片最多 6 张且必须是图片数据，整体不超过约 300KB
  s := case when p_snapshot is not null and jsonb_typeof(p_snapshot::jsonb) = 'object' then p_snapshot::jsonb else '{}'::jsonb end;
  if jsonb_typeof(s->'photos') = 'array' then
    for p in select value from jsonb_array_elements(s->'photos') loop
      exit when n >= 6;
      if jsonb_typeof(p) = 'string' and left(p::text, 22) like '"data:image/%' then
        v_photos := v_photos || jsonb_build_array(p); n := n + 1;
      end if;
    end loop;
  end if;
  v_clean := jsonb_build_object(
    'v', 1,
    'no', left(coalesce(s->>'no', ''), 50),
    'defect', left(coalesce(s->>'defect', ''), 100),
    'occurredOn', left(coalesce(s->>'occurredOn', ''), 20),
    'line', left(coalesce(s->>'line', ''), 100),
    'supplier', left(coalesce(s->>'supplier', ''), 100),
    'description', left(coalesce(s->>'description', ''), 2000),
    'photos', v_photos,
    'photosOmitted', coalesce((s->>'photosOmitted')::boolean, false));
  if octet_length(v_clean::text) > 300000 then
    return json_build_object('ok', false, 'error', 'snapshot_too_large');
  end if;
  insert into quality_case_shares (id, token, access_hash, owner_id, team_id, note_id, case_no, supplier_name, snapshot, supplier_data, expires_at, created_at, updated_at)
  values (gen_random_uuid(), p_token, crypt(upper(p_access_code), gen_salt('bf', 8)), p_owner_id, coalesce(p_team_id, ''), p_note_id,
          left(coalesce(p_case_no, ''), 50), left(coalesce(p_supplier_name, ''), 100),
          v_clean,
          '{}'::jsonb, p_expires_at, now(), now());
  return json_build_object('ok', true);
end;
$$;

-- 内部核对函数：不对接口开放
create or replace function qcs_check(p_token text, p_access_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v quality_case_shares%rowtype;
begin
  select * into v from quality_case_shares where token = p_token for update;
  if not found then
    return json_build_object('ok', false, 'error', 'not_found');
  end if;
  if v.revoked_at is not null then
    return json_build_object('ok', false, 'error', 'revoked');
  end if;
  if v.expires_at <= now() then
    return json_build_object('ok', false, 'error', 'expired');
  end if;
  if v.locked_until is not null and v.locked_until > now() then
    return json_build_object('ok', false, 'error', 'locked', 'waitSeconds', ceil(extract(epoch from (v.locked_until - now()))));
  end if;
  if p_access_code is null or length(p_access_code) <> 6 or v.access_hash <> crypt(upper(p_access_code), v.access_hash) then
    update quality_case_shares
      set failed_count = failed_count + 1,
          locked_until = case when failed_count + 1 >= 5 then now() + interval '5 minutes' else locked_until end
      where id = v.id;
    return json_build_object('ok', false, 'error', 'wrong_code', 'remaining', greatest(0, 4 - v.failed_count));
  end if;
  update quality_case_shares set failed_count = 0, locked_until = null where id = v.id;
  return json_build_object('ok', true, 'id', v.id);
end;
$$;

-- 供应商打开链接：核对访问码后，只返回允许供应商看到的内容
create or replace function qcs_open(p_token text, p_access_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  r json; v quality_case_shares%rowtype;
begin
  r := qcs_check(p_token, p_access_code);
  if (r->>'ok')::boolean is not true then return r; end if;
  select * into v from quality_case_shares where id = (r->>'id')::uuid;
  return json_build_object('ok', true, 'case', v.snapshot, 'data', v.supplier_data,
                           'supplierName', v.supplier_name, 'expiresAt', v.expires_at);
end;
$$;

-- 供应商提交内容：核对访问码后，只保存四个方面的五个字段
create or replace function qcs_submit(p_token text, p_access_code text, p_data json) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  r json; v_data jsonb := '{}'::jsonb; k text;
begin
  r := qcs_check(p_token, p_access_code);
  if (r->>'ok')::boolean is not true then return r; end if;
  if p_data is null or jsonb_typeof(p_data::jsonb) <> 'object' then
    return json_build_object('ok', false, 'error', 'bad_data');
  end if;
  foreach k in array array['interim', 'action', 'actionDate', 'hoshin', 'track'] loop
    if p_data::jsonb ? k then
      v_data := v_data || jsonb_build_object(k, left(coalesce(p_data::jsonb->>k, ''), 2000));
    end if;
  end loop;
  if v_data ? 'actionDate' and v_data->>'actionDate' <> '' and not (v_data->>'actionDate' ~ '^\d{4}-\d{2}-\d{2}$') then
    return json_build_object('ok', false, 'error', 'bad_date');
  end if;
  update quality_case_shares set supplier_data = v_data, updated_at = now() where id = (r->>'id')::uuid;
  return json_build_object('ok', true, 'submittedAt', now());
end;
$$;

-- 记录本人查看自己的链接（不返回访问码，访问码只保存了加密后的结果）
create or replace function qcs_list_mine(p_owner_id text) returns json
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(json_agg(row_to_json(t)), '[]'::json) from (
    select id, token, note_id as "noteId", case_no as "caseNo", supplier_name as "supplierName",
           snapshot->>'defect' as "defect",
           to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "expiresAt",
           case when revoked_at is not null then 'revoked'
                when expires_at <= now() then 'expired'
                when locked_until is not null and locked_until > now() then 'locked'
                else 'active' end as "state",
           supplier_data as "supplierData",
           to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "createdAt",
           to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "updatedAt"
    from quality_case_shares where owner_id = p_owner_id order by created_at desc
  ) t;
$$;

-- 记录本人作废自己的链接
create or replace function qcs_revoke(p_id uuid, p_owner_id text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare n integer;
begin
  update quality_case_shares set revoked_at = now(), updated_at = now()
    where id = p_id and owner_id = p_owner_id and revoked_at is null;
  get diagnostics n = row_count;
  return json_build_object('ok', n > 0);
end;
$$;

-- 只有通过接口调用的应用可以执行对外函数
revoke all on function qcs_create(text, text, text, text, text, text, text, json, timestamptz) from public;
revoke all on function qcs_check(text, text) from public;
revoke all on function qcs_open(text, text) from public;
revoke all on function qcs_submit(text, text, json) from public;
revoke all on function qcs_list_mine(text) from public;
revoke all on function qcs_revoke(uuid, text) from public;
revoke all on function qcs_check(text, text) from anon, authenticated;
grant execute on function qcs_create(text, text, text, text, text, text, text, json, timestamptz) to anon, authenticated;
grant execute on function qcs_open(text, text) to anon, authenticated;
grant execute on function qcs_submit(text, text, json) to anon, authenticated;
grant execute on function qcs_list_mine(text) to anon, authenticated;
grant execute on function qcs_revoke(uuid, text) to anon, authenticated;
