-- 账号密码（所有设备一致）
-- 2026-12-11 第二轮优化：只新增一张表和四个函数，不改动任何现有表或策略。
-- 设计：
--   1. member_passwords 开启行级权限但不设任何策略，任何身份都不能直接读写，只能通过下面的函数访问。
--   2. 密码用 pgcrypto 的 blowfish 加盐哈希保存，不保存明文。
--   3. 首次设置不需要旧密码（登录时按提示设置）；之后再修改必须提供正确的旧密码。
--   4. 连续输错 5 次（包括核对旧密码失败），锁定 5 分钟，由服务端计数。
--   5. 重置密码必须由管理员提供自己的管理密码，服务端核对通过才执行；审计记录先写入，写不进去就不重置。
--      管理员登录本身不需要密码；管理密码只用于重置成员密码，由管理员在团队页自行设置。

create extension if not exists pgcrypto with schema extensions;

create table if not exists member_passwords (
  member_id text primary key,
  password_hash text not null,
  failed_count integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table member_passwords enable row level security;

-- 查询某位成员是否已经设置了密码
create or replace function member_password_status(p_member_id text)
returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from member_passwords where member_id = p_member_id);
$$;

-- 设置或修改密码。已有密码时必须提供正确的旧密码；旧密码核对失败同样计入锁定次数。
create or replace function member_password_set(p_member_id text, p_new_password text, p_old_password text default null)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text;
  v_failed integer;
  v_locked timestamptz;
begin
  if p_member_id is null or p_member_id = '' then
    return json_build_object('ok', false, 'error', 'no_member');
  end if;
  if p_new_password is null or length(p_new_password) < 6 or length(p_new_password) > 64 then
    return json_build_object('ok', false, 'error', 'bad_password');
  end if;
  if not exists (select 1 from members where id = p_member_id) then
    return json_build_object('ok', false, 'error', 'no_member');
  end if;
  select password_hash, failed_count, locked_until into v_hash, v_failed, v_locked
    from member_passwords where member_id = p_member_id for update;
  if v_hash is not null then
    if v_locked is not null and v_locked > now() then
      return json_build_object('ok', false, 'error', 'locked', 'waitSeconds', ceil(extract(epoch from (v_locked - now()))));
    end if;
    if p_old_password is null or p_old_password = '' or length(p_old_password) > 64 or v_hash <> crypt(p_old_password, v_hash) then
      v_failed := coalesce(v_failed, 0) + 1;
      update member_passwords
        set failed_count = v_failed,
            locked_until = case when v_failed >= 5 then now() + interval '5 minutes' else locked_until end
        where member_id = p_member_id;
      return json_build_object('ok', false, 'error', 'old_password_wrong');
    end if;
  end if;
  insert into member_passwords (member_id, password_hash, failed_count, locked_until, updated_at)
  values (p_member_id, crypt(p_new_password, gen_salt('bf', 10)), 0, null, now())
  on conflict (member_id) do update
    set password_hash = excluded.password_hash, failed_count = 0, locked_until = null, updated_at = now();
  return json_build_object('ok', true);
end;
$$;

-- 校验密码。返回 none（没有设置过）、ok、wrong、locked。
create or replace function member_password_verify(p_member_id text, p_password text)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text;
  v_failed integer;
  v_locked timestamptz;
begin
  select password_hash, failed_count, locked_until into v_hash, v_failed, v_locked
    from member_passwords where member_id = p_member_id for update;
  if v_hash is null then
    return json_build_object('result', 'none');
  end if;
  if v_locked is not null and v_locked > now() then
    return json_build_object('result', 'locked', 'waitSeconds', ceil(extract(epoch from (v_locked - now()))));
  end if;
  if p_password is not null and length(p_password) between 1 and 64 and v_hash = crypt(p_password, v_hash) then
    update member_passwords set failed_count = 0, locked_until = null where member_id = p_member_id;
    return json_build_object('result', 'ok');
  end if;
  v_failed := coalesce(v_failed, 0) + 1;
  update member_passwords
    set failed_count = v_failed,
        locked_until = case when v_failed >= 5 then now() + interval '5 minutes' else locked_until end
    where member_id = p_member_id;
  return json_build_object('result', 'wrong');
end;
$$;

-- 管理员重置某位成员的密码（删除密码记录，该成员下次登录时重新设置）。
-- 必须提供管理员自己的管理密码并由服务端核对，不能只凭管理员编号。
create or replace function member_password_reset(p_member_id text, p_admin_id text, p_admin_password text)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text;
  v_failed integer;
  v_locked timestamptz;
begin
  if not exists (select 1 from members where id = p_admin_id and role = 'admin') then
    return json_build_object('ok', false, 'error', 'not_admin');
  end if;
  if not exists (select 1 from members where id = p_member_id) then
    return json_build_object('ok', false, 'error', 'no_member');
  end if;
  select password_hash, failed_count, locked_until into v_hash, v_failed, v_locked
    from member_passwords where member_id = p_admin_id for update;
  if v_hash is null then
    return json_build_object('ok', false, 'error', 'admin_password_required');
  end if;
  if v_locked is not null and v_locked > now() then
    return json_build_object('ok', false, 'error', 'locked', 'waitSeconds', ceil(extract(epoch from (v_locked - now()))));
  end if;
  if p_admin_password is null or length(p_admin_password) not between 1 and 64 or v_hash <> crypt(p_admin_password, v_hash) then
    v_failed := coalesce(v_failed, 0) + 1;
    update member_passwords
      set failed_count = v_failed,
          locked_until = case when v_failed >= 5 then now() + interval '5 minutes' else locked_until end
      where member_id = p_admin_id;
    return json_build_object('ok', false, 'error', 'admin_password_wrong');
  end if;
  update member_passwords set failed_count = 0, locked_until = null where member_id = p_admin_id;
  -- 审计记录先写入；写不进去就不执行重置
  begin
    insert into audit_logs (table_name, record_id, action, new_data, performed_by)
    values ('member_passwords', p_member_id, 'DELETE',
            json_build_object('event', 'password_reset', 'member_id', p_member_id), p_admin_id);
  exception when others then
    return json_build_object('ok', false, 'error', 'audit_failed');
  end;
  delete from member_passwords where member_id = p_member_id;
  return json_build_object('ok', true);
end;
$$;

-- 旧版本的重置函数只凭管理员编号就能重置，存在被冒用的风险，必须删除
drop function if exists member_password_reset(text, text);

-- 只有通过接口调用的应用可以执行这些函数
revoke all on function member_password_status(text) from public;
revoke all on function member_password_set(text, text, text) from public;
revoke all on function member_password_verify(text, text) from public;
revoke all on function member_password_reset(text, text, text) from public;
grant execute on function member_password_status(text) to anon, authenticated;
grant execute on function member_password_set(text, text, text) to anon, authenticated;
grant execute on function member_password_verify(text, text) to anon, authenticated;
grant execute on function member_password_reset(text, text, text) to anon, authenticated;
