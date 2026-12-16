-- ============================================================
-- 团队业务中台 数据库 Schema (V2 — 安全加固版)
-- 在 Supabase SQL Editor 中执行此脚本
-- 变更记录: RLS from using(true) → team_id隔离+角色权限
-- ============================================================

-- 启用必要扩展
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";  -- 用于字段加密

-- ==================== 辅助函数 ====================

/** 获取当前请求的团队ID (由前端通过 set_config 设置) */
create or replace function app_current_team_id()
returns text as $$
  select current_setting('app.current_team', true);
$$ language sql stable;

/** 获取当前请求的用户ID (由前端通过 set_config 设置) */
create or replace function app_current_user_id()
returns text as $$
  select current_setting('app.current_user_id', true);
$$ language sql stable;

/** 判断当前用户是否为指定团队的成员 */
create or replace function is_team_member(tid text)
returns boolean as $$
  select exists (
    select 1 from team_members
    where team_id = tid
      and member_id = app_current_user_id()
  );
$$ language sql stable security definer;

/** 判断当前用户在指定团队中的角色 */
create or replace function user_role_in_team(tid text)
returns text as $$
  select tm.role from team_members tm
  where tm.team_id = tid
    and tm.member_id = app_current_user_id()
  limit 1;
$$ language sql stable security definer;

/** 判断当前用户是否为团队管理员 */
create or replace function is_team_admin(tid text)
returns boolean as $$
  select user_role_in_team(tid) in ('admin', 'manager');
$$ language sql stable security definer;

-- ==================== 团队表 ====================
create table if not exists teams (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  description text,
  avatar text not null default '',
  invite_code text not null default gen_random_uuid()::text,
  owner_id text,
  settings jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- ==================== 团队-成员关联表 ====================
create table if not exists team_members (
  id text primary key default gen_random_uuid()::text,
  team_id text not null references teams(id) on delete cascade,
  member_id text not null references members(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'manager', 'member')),
  permissions jsonb default '[]'::jsonb,
  joined_at timestamptz default now(),
  unique(team_id, member_id)
);

-- ==================== 成员表 ====================
create table if not exists members (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  role text not null default 'member' check (role in ('admin', 'manager', 'member')),
  department text not null default '',
  avatar text not null default '',
  email text not null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  join_date text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  nickname text default '',
  phone text default '',
  wechat_id text default '',
  permissions jsonb default '[]'::jsonb,
  team_id text
);

-- ==================== 目标表 ====================
create table if not exists goals (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  description text,
  type text not null default 'okr' check (type in ('okr', 'kpi', 'milestone')),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done', 'blocked', 'cancelled')),
  parent_id text references goals(id) on delete cascade,
  level int not null default 0,
  start_date text not null,
  end_date text not null,
  owner_id text references members(id),
  key_results jsonb default '[]'::jsonb,
  progress int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  leader_id text references members(id),
  supporter_ids jsonb default '[]'::jsonb,
  canvas_x numeric default 0,
  canvas_y numeric default 0,
  priority text default 'medium',
  tags jsonb default '[]'::jsonb,
  category text default '',
  repeat_cycle text,
  discussion_thread_id text,
  summary text,
  tracking_records jsonb default '[]'::jsonb,
  attachments jsonb default '[]'::jsonb,
  selected_kr_ids jsonb default '[]'::jsonb,
  team_id text not null,
  deleted_at timestamptz
);

-- ==================== 项目表 ====================
create table if not exists projects (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  description text,
  goal_id text references goals(id) on delete set null,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done', 'blocked', 'cancelled')),
  start_date text not null,
  end_date text not null,
  owner_id text references members(id),
  member_ids jsonb default '[]'::jsonb,
  task_count int not null default 0,
  progress int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  leader_id text references members(id),
  supporter_ids jsonb default '[]'::jsonb,
  parent_id text,
  canvas_x numeric default 0,
  canvas_y numeric default 0,
  priority text default 'medium',
  tags jsonb default '[]'::jsonb,
  category text default '',
  repeat_cycle text,
  discussion_thread_id text,
  summary text,
  tracking_records jsonb default '[]'::jsonb,
  attachments jsonb default '[]'::jsonb,
  team_id text not null,
  deleted_at timestamptz
);

-- ==================== 任务表 ====================
create table if not exists tasks (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  description text,
  project_id text references projects(id) on delete set null,
  goal_id text references goals(id) on delete set null,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done', 'blocked', 'cancelled')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  assignee_id text references members(id),
  owner_id text references members(id),
  start_date text,
  due_date text,
  reminder_date text,
  completed_at timestamptz,
  subtasks jsonb default '[]'::jsonb,
  tags jsonb default '[]'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  leader_id text references members(id),
  supporter_ids jsonb default '[]'::jsonb,
  canvas_x numeric default 0,
  canvas_y numeric default 0,
  parent_id text,
  category text default '',
  repeat_cycle text,
  discussion_thread_id text,
  summary text,
  tracking_records jsonb default '[]'::jsonb,
  attachments jsonb default '[]'::jsonb,
  blocked_by jsonb default '[]'::jsonb,
  sprint_id text,
  team_id text not null,
  deleted_at timestamptz
);

-- ==================== 通知表 ====================
create table if not exists notifications (
  id text primary key default gen_random_uuid()::text,
  type text not null check (type in ('reminder', 'overdue', 'assigned', 'completed', 'goal_update')),
  title text not null,
  message text not null,
  related_id text not null,
  related_type text not null check (related_type in ('task', 'goal', 'project', 'note', 'knowledge')),
  member_id text references members(id),
  read boolean not null default false,
  created_at timestamptz default now(),
  team_id text not null
);

-- ==================== 活动记录表 ====================
create table if not exists activities (
  id text primary key default gen_random_uuid()::text,
  member_id text references members(id),
  action text not null,
  target_type text not null check (target_type in ('task', 'goal', 'project')),
  target_id text not null,
  target_title text not null,
  details text,
  created_at timestamptz default now(),
  team_id text not null
);

-- ==================== 关联链接表 ====================
create table if not exists item_links (
  id text primary key default gen_random_uuid()::text,
  source_id text not null,
  source_type text not null,
  target_id text not null,
  target_type text not null,
  label text default '',
  created_at timestamptz default now(),
  team_id text not null
);

-- ==================== 复盘表 ====================
create table if not exists reviews (
  id text primary key default gen_random_uuid()::text,
  period text not null,
  period_start text,
  period_end text,
  member_id text references members(id),
  content text,
  improvements jsonb default '[]'::jsonb,
  metrics jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  team_id text not null
);

-- ==================== 分类表 ====================
create table if not exists categories (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  color text default '#6366f1',
  icon text default '',
  applies_to text default '',
  created_at timestamptz default now(),
  team_id text not null
);

-- ==================== 标签表 ====================
create table if not exists tags (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  color text default '#6366f1',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  team_id text not null
);

-- ==================== 模板表 ====================
create table if not exists templates (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  description text,
  type text default '',
  content jsonb default '{}'::jsonb,
  created_by text references members(id),
  updated_by text references members(id),
  is_public boolean default false,
  category text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  team_id text not null
);

-- ==================== 日程事件表 ====================
create table if not exists schedule_events (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  description text,
  start_date text not null,
  end_date text not null,
  all_day boolean default false,
  color text default '#6366f1',
  linked_item_id text,
  linked_item_type text,
  member_id text references members(id),
  repeat_cycle text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  team_id text not null
);

-- ==================== 笔记表 ====================
create table if not exists notes (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  content text,
  folder text default '',
  color text default '#ffffff',
  is_pinned boolean default false,
  linked_item_id text,
  linked_item_type text,
  created_by text references members(id),
  updated_by text references members(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  category text default '',
  tags jsonb default '[]'::jsonb,
  team_id text not null
);

-- ==================== 评论表 ====================
create table if not exists comments (
  id text primary key default gen_random_uuid()::text,
  item_id text not null,
  item_type text not null,
  member_id text references members(id),
  member_name text default '',
  content text not null,
  created_at timestamptz default now(),
  mentioned_member_ids jsonb default '[]'::jsonb,
  is_read boolean default false,
  follow_up_required boolean default false,
  follow_up_status text default '',
  team_id text not null
);

-- ==================== 书签表 ====================
create table if not exists bookmarks (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  url text not null,
  category text default '',
  icon text default '',
  "order" int default 0,
  member_id text references members(id),
  created_at timestamptz default now(),
  team_id text not null
);

-- ==================== 保存视图表 ====================
create table if not exists saved_views (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  type text default '',
  filters jsonb default '{}'::jsonb,
  filter_logic text default 'and',
  member_id text references members(id),
  updated_at timestamptz default now(),
  created_at timestamptz default now(),
  team_id text not null
);

-- ==================== 状态流转规则表 ====================
create table if not exists status_flow_rules (
  id text primary key default gen_random_uuid()::text,
  from_status text not null,
  to_status text not null,
  allowed_roles jsonb default '[]'::jsonb,
  auto_actions jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  team_id text not null
);

-- ==================== 自动化规则表 ====================
create table if not exists automation_rules (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  enabled boolean default true,
  item_type text default '',
  trigger jsonb default '{}'::jsonb,
  condition jsonb default '{}'::jsonb,
  actions jsonb default '[]'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  team_id text not null
);

-- ==================== Sprint表 ====================
create table if not exists sprints (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  start_date text not null,
  end_date text not null,
  goal_ids jsonb default '[]'::jsonb,
  status text default 'active',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  team_id text not null
);

-- ==================== 知识库表 ====================
create table if not exists knowledge (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  content text,
  category text default '',
  tags jsonb default '[]'::jsonb,
  status text default 'active' check (status in ('active', 'draft', 'archived')),
  assignee_id text,
  priority text default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  due_date timestamptz,
  metadata jsonb default '{}'::jsonb,
  visibility text default 'team' check (visibility in ('personal', 'team', 'team_editable')),
  member_id text references members(id),
  related_items jsonb default '[]'::jsonb,
  color text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  team_id text not null
);

-- ==================== 审计日志表 ====================
create table if not exists audit_logs (
  id text primary key default gen_random_uuid()::text,
  table_name text not null,
  record_id text not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data jsonb,
  new_data jsonb,
  performed_by text,
  team_id text,
  created_at timestamptz default now()
);

-- ==================== 功能开关表 ====================
create table if not exists feature_flags (
  key text primary key,
  enabled boolean not null default false,
  team_ids jsonb default '[]'::jsonb,
  description text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
-- 审计日志只能插入，不能删除或更新
alter table audit_logs enable row level security;
create policy "Audit logs: team members can read" on audit_logs
  for select using (team_id = app_current_team_id() and is_team_member(team_id));
create policy "Audit logs: system insert only" on audit_logs
  for insert with check (true);  -- 触发器写入，允许系统插入
create policy "Audit logs: no update" on audit_logs
  for update using (false) with check (false);
create policy "Audit logs: no delete" on audit_logs
  for delete using (false);

-- 功能开关：团队成员可读，admin可写
alter table feature_flags enable row level security;
create policy "Feature flags: authenticated read" on feature_flags
  for select using (true);
create policy "Feature flags: admin can insert" on feature_flags
  for insert with check (is_team_admin(app_current_team_id()));
create policy "Feature flags: admin can update" on feature_flags
  for update using (is_team_admin(app_current_team_id()));

-- ==================== 索引 ====================
create index if not exists idx_goals_parent on goals(parent_id);
create index if not exists idx_goals_status on goals(status);
create index if not exists idx_goals_team on goals(team_id);
create index if not exists idx_projects_goal on projects(goal_id);
create index if not exists idx_projects_status on projects(status);
create index if not exists idx_projects_team on projects(team_id);
create index if not exists idx_tasks_project on tasks(project_id);
create index if not exists idx_tasks_assignee on tasks(assignee_id);
create index if not exists idx_tasks_status on tasks(status);
create index if not exists idx_tasks_team on tasks(team_id);
create index if not exists idx_notifications_member on notifications(member_id);
create index if not exists idx_notifications_team on notifications(team_id);
create index if not exists idx_activities_member on activities(member_id);
create index if not exists idx_activities_team on activities(team_id);
create index if not exists idx_team_members_team on team_members(team_id);
create index if not exists idx_team_members_member on team_members(member_id);
create index if not exists idx_audit_logs_team on audit_logs(team_id);
create index if not exists idx_audit_logs_table on audit_logs(table_name);

-- ==================== Row Level Security ====================
-- 核心原则：团队隔离 + 角色权限
-- 所有策略基于 app_current_team_id() 和 app_current_user_id()

-- === members 表 ===
alter table members enable row level security;

create policy "Members: team members can read" on members
  for select using (
    -- 成员可看到同团队成员
    team_id = app_current_team_id()
    or id in (
      select tm.member_id from team_members tm
      where tm.team_id = app_current_team_id()
    )
  );

create policy "Members: admin can insert" on members
  for insert with check (
    is_team_admin(app_current_team_id())
  );

create policy "Members: self or admin can update" on members
  for update using (
    id = app_current_user_id()
    or is_team_admin(app_current_team_id())
  );

create policy "Members: admin can delete" on members
  for delete using (
    is_team_admin(app_current_team_id())
  );

-- === teams 表 ===
alter table teams enable row level security;

create policy "Teams: members can read their teams" on teams
  for select using (
    id = app_current_team_id()
    or owner_id = app_current_user_id()
    or id in (
      select tm.team_id from team_members tm
      where tm.member_id = app_current_user_id()
    )
  );

create policy "Teams: owner can update" on teams
  for update using (
    owner_id = app_current_user_id()
  );

create policy "Teams: owner can delete" on teams
  for delete using (
    owner_id = app_current_user_id()
  );

-- === team_members 表 ===
alter table team_members enable row level security;

create policy "Team members: team members can read" on team_members
  for select using (
    team_id = app_current_team_id()
  );

create policy "Team members: admin can insert" on team_members
  for insert with check (
    is_team_admin(team_id)
  );

create policy "Team members: admin can update" on team_members
  for update using (
    is_team_admin(team_id)
  );

create policy "Team members: admin can delete" on team_members
  for delete using (
    is_team_admin(team_id)
  );

-- === goals 表 ===
alter table goals enable row level security;

create policy "Goals: team members can read" on goals
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Goals: team members can insert" on goals
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Goals: team members can update" on goals
  for update using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Goals: admin can delete" on goals
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === projects 表 ===
alter table projects enable row level security;

create policy "Projects: team members can read" on projects
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Projects: team members can insert" on projects
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Projects: team members can update" on projects
  for update using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Projects: admin can delete" on projects
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === tasks 表 ===
alter table tasks enable row level security;

create policy "Tasks: team members can read" on tasks
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Tasks: team members can insert" on tasks
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Tasks: team members can update" on tasks
  for update using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Tasks: admin can delete" on tasks
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === notifications 表 ===
alter table notifications enable row level security;

create policy "Notifications: team members can read own" on notifications
  for select using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Notifications: system can insert" on notifications
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Notifications: owner or admin can update" on notifications
  for update using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Notifications: admin can delete" on notifications
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === activities 表 ===
alter table activities enable row level security;

create policy "Activities: team members can read" on activities
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Activities: team members can insert" on activities
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

-- activities 表不可更新和删除（审计性质）
create policy "Activities: no update" on activities
  for update using (false) with check (false);
create policy "Activities: no delete" on activities
  for delete using (false);

-- === item_links 表 ===
alter table item_links enable row level security;

create policy "Item links: team members can read" on item_links
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Item links: team members can insert" on item_links
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Item links: team members can update" on item_links
  for update using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Item links: admin can delete" on item_links
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === reviews 表 ===
alter table reviews enable row level security;

create policy "Reviews: team members can read" on reviews
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Reviews: team members can insert" on reviews
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Reviews: owner or admin can update" on reviews
  for update using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Reviews: owner or admin can delete" on reviews
  for delete using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

-- === categories 表 ===
alter table categories enable row level security;

create policy "Categories: team members can read" on categories
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Categories: team members can insert" on categories
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Categories: team members can update" on categories
  for update using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Categories: admin can delete" on categories
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === tags 表 ===
alter table tags enable row level security;

create policy "Tags: team members can read" on tags
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Tags: team members can insert" on tags
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Tags: team members can update" on tags
  for update using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Tags: admin can delete" on tags
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === templates 表 ===
alter table templates enable row level security;

create policy "Templates: team members can read" on templates
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Templates: team members can insert" on templates
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Templates: owner or admin can update" on templates
  for update using (
    team_id = app_current_team_id()
    and (created_by = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Templates: owner or admin can delete" on templates
  for delete using (
    team_id = app_current_team_id()
    and (created_by = app_current_user_id() or is_team_admin(team_id))
  );

-- === schedule_events 表 ===
alter table schedule_events enable row level security;

create policy "Schedule events: team members can read" on schedule_events
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Schedule events: team members can insert" on schedule_events
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Schedule events: owner or admin can update" on schedule_events
  for update using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Schedule events: admin can delete" on schedule_events
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === notes 表 ===
alter table notes enable row level security;

create policy "Notes: team members can read" on notes
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Notes: team members can insert" on notes
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Notes: owner or admin can update" on notes
  for update using (
    team_id = app_current_team_id()
    and (created_by = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Notes: owner or admin can delete" on notes
  for delete using (
    team_id = app_current_team_id()
    and (created_by = app_current_user_id() or is_team_admin(team_id))
  );

-- === comments 表 ===
alter table comments enable row level security;

create policy "Comments: team members can read" on comments
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Comments: team members can insert" on comments
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Comments: author or admin can update" on comments
  for update using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Comments: author or admin can delete" on comments
  for delete using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

-- === bookmarks 表 ===
alter table bookmarks enable row level security;

create policy "Bookmarks: team members can read" on bookmarks
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Bookmarks: team members can insert" on bookmarks
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Bookmarks: owner or admin can update" on bookmarks
  for update using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Bookmarks: owner or admin can delete" on bookmarks
  for delete using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

-- === saved_views 表 ===
alter table saved_views enable row level security;

create policy "Saved views: team members can read" on saved_views
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Saved views: team members can insert" on saved_views
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Saved views: owner or admin can update" on saved_views
  for update using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Saved views: owner or admin can delete" on saved_views
  for delete using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

-- === status_flow_rules 表 ===
alter table status_flow_rules enable row level security;

create policy "Status flow rules: team members can read" on status_flow_rules
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Status flow rules: admin can write" on status_flow_rules
  for insert with check (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

create policy "Status flow rules: admin can update" on status_flow_rules
  for update using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

create policy "Status flow rules: admin can delete" on status_flow_rules
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === automation_rules 表 ===
alter table automation_rules enable row level security;

create policy "Automation rules: team members can read" on automation_rules
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Automation rules: admin can write" on automation_rules
  for insert with check (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

create policy "Automation rules: admin can update" on automation_rules
  for update using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

create policy "Automation rules: admin can delete" on automation_rules
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === sprints 表 ===
alter table sprints enable row level security;

create policy "Sprints: team members can read" on sprints
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Sprints: team members can insert" on sprints
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Sprints: team members can update" on sprints
  for update using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Sprints: admin can delete" on sprints
  for delete using (
    team_id = app_current_team_id() and is_team_admin(team_id)
  );

-- === knowledge 表 ===
alter table knowledge enable row level security;

create policy "Knowledge: team members can read" on knowledge
  for select using (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Knowledge: team members can insert" on knowledge
  for insert with check (
    team_id = app_current_team_id() and is_team_member(team_id)
  );

create policy "Knowledge: owner or admin can update" on knowledge
  for update using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

create policy "Knowledge: owner or admin can delete" on knowledge
  for delete using (
    team_id = app_current_team_id()
    and (member_id = app_current_user_id() or is_team_admin(team_id))
  );

-- ==================== 审计触发器 ====================

/** 通用审计日志触发器函数 */
create or replace function audit_trigger_func()
returns trigger as $$
declare
  tid text;
begin
  -- 获取team_id（优先从NEW，DELETE时从OLD）
  if tg_op = 'DELETE' then
    tid := coalesce(old.team_id, app_current_team_id());
  else
    tid := coalesce(new.team_id, app_current_team_id());
  end if;

  insert into audit_logs (table_name, record_id, action, old_data, new_data, performed_by, team_id)
  values (
    tg_table_name,
    coalesce(new.id, old.id),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end,
    app_current_user_id(),
    tid
  );
  return coalesce(new, old);
end;
$$ language plpgsql security definer;

-- 为核心业务表创建审计触发器
create trigger audit_goals after insert or update or delete on goals
  for each row execute function audit_trigger_func();

create trigger audit_projects after insert or update or delete on projects
  for each row execute function audit_trigger_func();

create trigger audit_tasks after insert or update or delete on tasks
  for each row execute function audit_trigger_func();

create trigger audit_members after insert or update or delete on members
  for each row execute function audit_trigger_func();

create trigger audit_team_members after insert or update or delete on team_members
  for each row execute function audit_trigger_func();

-- ==================== members 表自动更新触发器 ====================

create or replace function update_members_timestamp()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger members_updated_at before update on members
  for each row execute function update_members_timestamp();

-- ==================== 启用 Realtime ====================
alter publication supabase_realtime add table goals;
alter publication supabase_realtime add table projects;
alter publication supabase_realtime add table tasks;
alter publication supabase_realtime add table notifications;
alter publication supabase_realtime add table activities;
alter publication supabase_realtime add table comments;
alter publication supabase_realtime add table item_links;
alter publication supabase_realtime add table knowledge;
alter publication supabase_realtime add table notes;

-- ==================== 附件存储桶 ====================
insert into storage.buckets (id, name, public) values ('attachments', 'attachments', true) on conflict (id) do nothing;

-- 附件桶存储策略：认证用户才能上传，公开读取
create policy "Allow public read on attachments" on storage.objects
  for select using (bucket_id = 'attachments');

create policy "Allow authenticated upload on attachments" on storage.objects
  for insert with check (
    bucket_id = 'attachments'
    and auth.role() = 'authenticated'
  );

create policy "Allow authenticated update on attachments" on storage.objects
  for update using (
    bucket_id = 'attachments'
    and auth.role() = 'authenticated'
  );

create policy "Allow authenticated delete on attachments" on storage.objects
  for delete using (
    bucket_id = 'attachments'
    and auth.role() = 'authenticated'
  );

-- ==================== 设置当前用户上下文的RPC ====================

/** 前端登录后调用此函数设置当前用户的团队和身份上下文
 *  设置 app.current_team 和 app.current_user（RLS策略引用的配置名）
 *  同时保留 _id 后缀版本用于向后兼容
 */
create or replace function set_app_context(p_team_id text, p_user_id text)
returns void as $$
begin
  perform set_config('app.current_team', p_team_id, false);
  perform set_config('app.current_user', p_user_id, false);
  -- backward compat
  perform set_config('app.current_team_id', p_team_id, false);
  perform set_config('app.current_user_id', p_user_id, false);
end;
$$ language plpgsql security definer;

-- ==================== 成员表敏感字段脱敏视图 ====================

create or replace view members_safe as
select
  id, name, role, department, avatar, status, join_date,
  created_at, updated_at, nickname, permissions, team_id,
  -- 脱敏字段：非admin只能看前1位+后1位+***
  case
    when user_role_in_team(coalesce(team_id, app_current_team_id())) in ('admin', 'manager')
    then email
    else overlay(email placing '***' from 2 for length(email) - 2)
  end as email,
  case
    when user_role_in_team(coalesce(team_id, app_current_team_id())) in ('admin', 'manager')
    then phone
    else case when length(phone) >= 4
         then overlay(phone placing '****' from 4 for length(phone) - 4)
         else '****'
    end
  end as phone,
  wechat_id
from members;

-- ==================== Push 订阅表 ====================

/** Web Push 订阅信息 — 用于服务端推送通知 */
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,   -- Push 订阅端点 URL
  p256dh text,                      -- 客户端公钥
  auth text,                        -- 客户端认证密钥
  user_id text,                     -- 关联用户 (可选, 未登录时为空)
  user_agent text,                  -- 浏览器 UA (用于调试)
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- RLS 策略: 已登录用户可管理自己的订阅, 匿名用户可插入
alter table push_subscriptions enable row level security;

create policy "Anyone can insert push subscription"
  on push_subscriptions for insert
  with check (true);

create policy "Users can read own push subscriptions"
  on push_subscriptions for select
  using (user_id = auth.uid()::text or user_id is null);

create policy "Users can delete own push subscriptions"
  on push_subscriptions for delete
  using (user_id = auth.uid()::text or user_id is null);

-- 更新触发器
create or replace function update_push_subscription_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger push_subscriptions_updated_at
  before update on push_subscriptions
  for each row execute function update_push_subscription_updated_at();

-- 索引
create index if not exists idx_push_subscriptions_user_id on push_subscriptions(user_id);
create index if not exists idx_push_subscriptions_endpoint on push_subscriptions(endpoint);

-- ===== 账号密码（2026-12-11 第二轮优化新增；与 supabase/migrations/20261211_account_passwords.sql 保持一致） =====
-- 账号密码（所有设备一致）
-- 2026-12-11 第二轮优化：只新增一张表和四个函数，不改动任何现有表或策略。
-- 设计：
--   1. member_passwords 开启行级权限但不设任何策略，任何身份都不能直接读写，只能通过下面的函数访问。
--   2. 密码用 pgcrypto 的 blowfish 加盐哈希保存，不保存明文。
--   3. 首次设置不需要旧密码（登录时按提示设置）；之后再修改必须提供正确的旧密码。
--   4. 连续输错 5 次（包括核对旧密码失败），锁定 5 分钟，由服务端计数。
--   5. 重置密码必须由管理员提供自己的管理密码，服务端核对通过才执行；审计记录先写入，写不进去就不重置。
--      管理员登录本身不需要密码；管理密码只用于重置成员密码，由管理员在团队页自行设置。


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

-- ===== 供应商链接（2026-12-11 第二轮优化新增；与 supabase/migrations/20261211_quality_case_shares.sql 保持一致） =====
-- 质量问题记录的供应商链接
-- 2026-12-11 第二轮优化：只新增一张表和五个函数，不改动任何现有表或策略。
-- 设计：
--   1. quality_case_shares 开启行级权限但不设任何策略，任何身份都不能直接读写，只能通过下面的函数访问。
--   2. 链接里的随机串（token）由前端生成，至少 20 位；访问码 6 位，由服务端加密保存，不保存明文。
--   3. 打开链接和提交内容都必须由服务端核对访问码；累计输错 5 次锁定 5 分钟。
--   4. 供应商能看到的问题信息在生成链接时由记录本人确定，存在 snapshot 里；供应商提交的内容存在 supplier_data 里，
--           只允许四个方面的五个字段。
--   5. 作废和查看自己的链接，只凭记录本人的成员编号（与系统其他部分的做法一致）。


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

-- ==================== 团队共同记忆（2026-12-16） ====================
-- 与 supabase/migrations/20261216_assistant_team_data.sql 相同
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
drop policy if exists "Assistant team data: team members can read" on assistant_team_data;
create policy "Assistant team data: team members can read"
on assistant_team_data for select
using (team_id = app_current_team_id() and is_team_member(team_id));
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
drop policy if exists "Assistant team data: admin deletes" on assistant_team_data;
create policy "Assistant team data: admin deletes"
on assistant_team_data for delete
using (team_id = app_current_team_id() and is_team_admin(team_id));
