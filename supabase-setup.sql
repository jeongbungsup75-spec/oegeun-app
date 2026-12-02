-- 외근·출장 관리 — Supabase 초기 설정
-- Supabase 대시보드 > SQL Editor 에 전체를 붙여 넣고 Run 하세요. (여러 번 실행해도 안전)
-- ▼ 맨 아래 '관리자 이메일'을 본인 이메일로 바꾼 뒤 실행하세요.

create table if not exists public.docs (
  col text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  owner uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (col, id)
);
create index if not exists docs_date_idx on public.docs (col, (data->>'date'));
create index if not exists docs_to_idx on public.docs (col, (data->>'to'));

create table if not exists public.blobs (
  id text primary key,
  data text not null check (length(data) < 1500000),
  owner uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.allowed (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);
create table if not exists public.app_admins (
  email text primary key check (email = lower(email))
);

-- 권한 확인 함수
create or replace function public.my_email() returns text language sql stable as
$$ select lower(coalesce(auth.jwt()->>'email','')) $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from app_admins where email = my_email()) $$;
create or replace function public.is_member() returns boolean language sql stable security definer set search_path = public as
$$ select is_admin() or exists(select 1 from allowed where email = my_email()) $$;
create or replace function public.my_access() returns json language sql stable security definer set search_path = public as
$$ select json_build_object('admin', is_admin(), 'member', is_member()) $$;

-- 쓰기 규칙: 컬렉션별로 누가 쓸 수 있는지
create or replace function public.can_write(p_col text, p_id text, p_data jsonb) returns boolean language sql stable as $$
  select case
    when public.is_admin() then true
    when not public.is_member() then false
    when p_col in ('places','staff','settings','vendorpay') then false
    when p_col in ('members','profiles') then p_id = auth.uid()::text
    when p_col in ('visits','reports','leaves') then coalesce(p_data->>'uid','') = auth.uid()::text or (p_col = 'leaves' and coalesce(p_data->>'uid','') = '')
    else true
  end
$$;

-- 부분 수정 (Firestore update와 같은 동작: 최상위 필드만 덮어씀)
create or replace function public.doc_update(p_col text, p_id text, p_patch jsonb) returns integer language plpgsql as $$
declare n integer;
begin
  update public.docs set data = data || p_patch, updated_at = now() where col = p_col and id = p_id;
  get diagnostics n = row_count;
  return n;
end $$;

alter table public.docs enable row level security;
alter table public.blobs enable row level security;
alter table public.allowed enable row level security;
alter table public.app_admins enable row level security;

drop policy if exists docs_read on public.docs;
drop policy if exists docs_ins on public.docs;
drop policy if exists docs_upd on public.docs;
drop policy if exists docs_del on public.docs;
create policy docs_read on public.docs for select to authenticated
  using (public.is_member() and (col <> 'vendorpay' or public.is_admin()));
create policy docs_ins on public.docs for insert to authenticated
  with check (public.can_write(col, id, data));
create policy docs_upd on public.docs for update to authenticated
  using (public.can_write(col, id, data)) with check (public.can_write(col, id, data));
create policy docs_del on public.docs for delete to authenticated
  using (public.can_write(col, id, data));

drop policy if exists blobs_read on public.blobs;
drop policy if exists blobs_ins on public.blobs;
drop policy if exists blobs_del on public.blobs;
create policy blobs_read on public.blobs for select to authenticated using (public.is_member());
create policy blobs_ins on public.blobs for insert to authenticated with check (public.is_member() and owner = auth.uid());
create policy blobs_del on public.blobs for delete to authenticated using (public.is_admin() or owner = auth.uid());

drop policy if exists allowed_read on public.allowed;
drop policy if exists allowed_write on public.allowed;
create policy allowed_read on public.allowed for select to authenticated using (public.is_admin() or email = public.my_email());
create policy allowed_write on public.allowed for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- app_admins: 정책 없음 = 앱에서 읽기·쓰기 불가 (SQL Editor에서만 관리)

-- 실시간 반영
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- ▼▼▼ 관리자 이메일 (여러 명이면 줄을 복사해서 추가) ▼▼▼
insert into public.app_admins (email) values (lower('관리자이메일@example.com')) on conflict do nothing;
