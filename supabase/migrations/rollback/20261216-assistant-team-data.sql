-- 回滚：删除「团队共同记忆」数据表。
-- 注意：这张表里的团队原则、团队与模块 Agent、业务闭环数据会随之删除；各成员设备上本机的副本不受影响。
drop table if exists assistant_team_data;
