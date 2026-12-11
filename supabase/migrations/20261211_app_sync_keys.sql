-- 团队同步通知通道的密钥（配合通行凭证）
-- 2026-12-11：每个团队一个随机密钥，签发凭证时一并返回；成员用它组成设备之间互相通知“数据有更新”的通道名称。
-- 通道里只传递“哪张表的哪一条变了”，不传数据内容；没有密钥的人进不了通道。
-- 只新增对象，不改动任何现有表或策略。

create table if not exists app_sync_keys (
  team_id text primary key,
  sync_key text not null,
  created_at timestamptz not null default now()
);
alter table app_sync_keys enable row level security;

create or replace function app_issue_ticket(p_member_id text, p_team_id text default '', p_password text default null) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_role text;
  v_hash text;
  v_res json;
  v_token text;
  v_team text;
  v_sync text;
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
  v_team := coalesce(p_team_id, '');
  if v_team <> '' and v_role <> 'admin'
     and not exists (select 1 from team_members tm where tm.member_id = p_member_id and tm.team_id = v_team) then
    return json_build_object('ok', false, 'error', 'not_team_member');
  end if;
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into app_tickets (token, member_id, team_id, expires_at)
  values (v_token, p_member_id, v_team, now() + interval '30 days');
  -- 团队的通知通道密钥：第一次签发时生成，之后保持不变
  if v_team = '' then
    v_sync := encode(gen_random_bytes(16), 'hex');
  else
    insert into app_sync_keys (team_id, sync_key) values (v_team, encode(gen_random_bytes(16), 'hex'))
      on conflict (team_id) do nothing;
    select sync_key into v_sync from app_sync_keys where team_id = v_team;
  end if;
  return json_build_object('ok', true, 'ticket', v_token, 'expiresAt', now() + interval '30 days', 'syncKey', v_sync);
end;
$$;

revoke all on function app_issue_ticket(text, text, text) from public;
grant execute on function app_issue_ticket(text, text, text) to anon, authenticated;
