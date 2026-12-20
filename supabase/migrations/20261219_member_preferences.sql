-- 个人设置跟随账号（2026-12-19 用户确认）：主题、布局、文字大小、功能开关等界面偏好，每位成员在云端保存一份。
-- 说明：只保存界面偏好；登录状态、通行凭证、密码、AI 密钥、邮件配置等不保存在这张表里。
-- 执行前需要用户确认（用户已于 2026-12-19 同意建表）。

create table if not exists member_preferences (
  member_id text primary key,
  team_id text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table member_preferences enable row level security;

-- 每位成员只能读取自己的那一份
drop policy if exists "Member preferences: members read their own" on member_preferences;
create policy "Member preferences: members read their own"
on member_preferences for select
using (member_id = app_current_user_id());

-- 每位成员只能写入自己的那一份，并且只能写进自己当前所在的团队
drop policy if exists "Member preferences: members insert their own" on member_preferences;
create policy "Member preferences: members insert their own"
on member_preferences for insert
with check (member_id = app_current_user_id() and team_id = app_current_team_id());

drop policy if exists "Member preferences: members update their own" on member_preferences;
create policy "Member preferences: members update their own"
on member_preferences for update
using (member_id = app_current_user_id())
with check (member_id = app_current_user_id() and team_id = app_current_team_id());

-- 每次更新时把更新时间写成数据库的当前时间（两台设备的时钟可能不一致，比较新旧时统一用数据库的时间）
drop trigger if exists "member_preferences_set_updated_at" on member_preferences;
drop function if exists member_preferences_touch();
create function member_preferences_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger "member_preferences_set_updated_at"
before update on member_preferences
for each row execute function member_preferences_touch();
