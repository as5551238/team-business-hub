-- 应用通行凭证（每次请求携带的身份凭证）
-- 2026-12-11：配合权限改造新增。只新增对象，不改动任何现有表或策略。
-- 设计：
--   1. 成员登录成功后，由 app_issue_ticket 签发一张 30 天有效的随机凭证；应用在每次请求里通过请求头 x-app-ticket 带上。
--   2. 设了密码的成员（以及设了管理密码的管理员）签发前必须核对密码；还没有密码的成员沿用现有的登录方式（12 月 14 日起要求设置密码）。
--   3. 权限策略通过 app_ctx_team()、app_ctx_user() 读取凭证里的团队和成员；没有凭证或凭证失效时返回空。
--   4. app_legacy_open() 在截止时间之前返回真，表示沿用原来的放行方式，给所有设备留出升级到新版本的时间；
--      截止之后只认有效凭证。出现问题时，把 app_security_settings 的 legacy_force_open 设为真即可恢复原来的放行方式。

create extension if not exists pgcrypto with schema extensions;

create table if not exists app_tickets (
  token text primary key,
  member_id text not null,
  team_id text not null default '',
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists app_tickets_member_idx on app_tickets(member_id);
alter table app_tickets enable row level security;

create table if not exists app_security_settings (
  id integer primary key default 1,
  legacy_open_until timestamptz not null default '2026-12-14 09:00:00+08',
  legacy_force_open boolean not null default false
);
insert into app_security_settings (id) values (1) on conflict (id) do nothing;
alter table app_security_settings enable row level security;

-- 截止时间之前（或被强制打开时）为真。会话里设置了 app.legacy_open 时以它为准，仅用于测试。
create or replace function app_legacy_open() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(current_setting('app.legacy_open', true), '')::boolean,
    (select legacy_force_open or now() < legacy_open_until from app_security_settings where id = 1)
  );
$$;

-- 当前请求携带的凭证内容：{ member, team, admin }；没有有效凭证时为空
create or replace function app_ctx() returns json
language sql stable security definer set search_path = public as $$
  select case when t.token is null then null else
      json_build_object('member', t.member_id, 'team', nullif(t.team_id, ''),
                        'admin', exists(select 1 from members m where m.id = t.member_id and m.role = 'admin'))
    end
  from (
    select tk.token, tk.member_id, tk.team_id from app_tickets tk
    where tk.token = coalesce(current_setting('request.headers', true)::json->>'x-app-ticket', '')
      and tk.revoked_at is null and tk.expires_at > now()
    limit 1
  ) t;
$$;

create or replace function app_ctx_team() returns text
language sql stable security definer set search_path = public as $$
  select app_ctx()->>'team';
$$;

create or replace function app_ctx_user() returns text
language sql stable security definer set search_path = public as $$
  select app_ctx()->>'member';
$$;

create or replace function app_ctx_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((app_ctx()->>'admin')::boolean, false);
$$;

-- 原有的两个读取函数：优先使用凭证里的值，没有凭证时沿用原来的会话变量
create or replace function app_current_team_id() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(app_ctx_team(), current_setting('app.current_team_id', true));
$$;

create or replace function app_current_user_id() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(app_ctx_user(), current_setting('app.current_user_id', true));
$$;

-- 签发凭证
create or replace function app_issue_ticket(p_member_id text, p_team_id text default '', p_password text default null) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_role text;
  v_hash text;
  v_res json;
  v_token text;
begin
  if p_member_id is null or p_member_id = '' then
    return json_build_object('ok', false, 'error', 'no_member');
  end if;
  select m.role, (select pw.password_hash from member_passwords pw where pw.member_id = m.id)
    into v_role, v_hash from members m where m.id = p_member_id;
  if v_role is null then
    return json_build_object('ok', false, 'error', 'no_member');
  end if;
  if v_hash is not null then
    if p_password is null or p_password = '' then
      return json_build_object('ok', false, 'error', 'password_required');
    end if;
    v_res := member_password_verify(p_member_id, p_password);
    if coalesce(v_res->>'result', '') <> 'ok' then
      return json_build_object('ok', false, 'error', 'password', 'detail', v_res->>'result');
    end if;
  end if;
  if coalesce(p_team_id, '') <> '' and v_role <> 'admin'
     and not exists (select 1 from team_members tm where tm.member_id = p_member_id and tm.team_id = p_team_id) then
    return json_build_object('ok', false, 'error', 'not_team_member');
  end if;
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into app_tickets (token, member_id, team_id, expires_at)
  values (v_token, p_member_id, coalesce(p_team_id, ''), now() + interval '30 days');
  return json_build_object('ok', true, 'ticket', v_token, 'expiresAt', now() + interval '30 days');
end;
$$;

-- 退出登录时作废凭证（只能作废自己持有的那张）
create or replace function app_revoke_ticket(p_ticket text) returns void
language sql security definer set search_path = public as $$
  update app_tickets set revoked_at = now() where token = p_ticket and revoked_at is null;
$$;

revoke all on function app_legacy_open() from public;
revoke all on function app_ctx() from public;
revoke all on function app_ctx_team() from public;
revoke all on function app_ctx_user() from public;
revoke all on function app_ctx_is_admin() from public;
revoke all on function app_current_team_id() from public;
revoke all on function app_current_user_id() from public;
revoke all on function app_issue_ticket(text, text, text) from public;
revoke all on function app_revoke_ticket(text) from public;
grant execute on function app_legacy_open() to anon, authenticated;
grant execute on function app_ctx() to anon, authenticated;
grant execute on function app_ctx_team() to anon, authenticated;
grant execute on function app_ctx_user() to anon, authenticated;
grant execute on function app_ctx_is_admin() to anon, authenticated;
grant execute on function app_current_team_id() to anon, authenticated;
grant execute on function app_current_user_id() to anon, authenticated;
grant execute on function app_issue_ticket(text, text, text) to anon, authenticated;
grant execute on function app_revoke_ticket(text) to anon, authenticated;
