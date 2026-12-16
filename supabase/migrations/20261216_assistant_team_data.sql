-- 团队共同记忆上云：团队原则、团队与模块 Agent、业务闭环状态保存在云端，按团队隔离
-- 说明：个人层级的 Agent、外部信息渠道的个人开关、个人成长数据不在这张表里（它们属于个人，继续保存在本人设备上）。
-- 这份脚本还没有在云端执行；执行前需要用户确认。

create table if not exists assistant_team_data (
  id text primary key default gen_random_uuid()::text,
  team_id text not null,
  -- principles（团队原则）| agents（团队与模块 Agent）| loop（业务闭环状态）
  kind text not null,
  data jsonb not null default '{}'::jsonb,
  updated_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assistant_team_data_team_kind unique (team_id, kind)
);

alter table assistant_team_data enable row level security;

-- 团队成员都可以读取本团队的数据
drop policy if exists "Assistant team data: team members can read" on assistant_team_data;
create policy "Assistant team data: team members can read"
on assistant_team_data for select
using (team_id = app_current_team_id() and is_team_member(team_id));

-- 团队原则、团队与模块 Agent 只有管理员可以写；业务闭环状态团队成员都可以写
drop policy if exists "Assistant team data: admin writes principles and agents, members write loop" on assistant_team_data;
create policy "Assistant team data: admin writes principles and agents, members write loop"
on assistant_team_data for insert
with check (
  team_id = app_current_team_id()
  and is_team_member(team_id)
  and (kind = 'loop' or is_team_admin(team_id))
);

drop policy if exists "Assistant team data: admin updates principles and agents, members update loop" on assistant_team_data;
create policy "Assistant team data: admin updates principles and agents, members update loop"
on assistant_team_data for update
using (
  team_id = app_current_team_id()
  and is_team_member(team_id)
  and (kind = 'loop' or is_team_admin(team_id))
)
with check (
  team_id = app_current_team_id()
  and is_team_member(team_id)
  and (kind = 'loop' or is_team_admin(team_id))
);

-- 只有管理员可以删除
drop policy if exists "Assistant team data: admin deletes" on assistant_team_data;
create policy "Assistant team data: admin deletes"
on assistant_team_data for delete
using (team_id = app_current_team_id() and is_team_admin(team_id));
