-- ============================================================
-- Tiệm Nàng Thơ — Supabase PostgreSQL + Storage Schema
-- Chạy toàn bộ file này trong Supabase Dashboard -> SQL Editor
-- ============================================================

-- 1. Bảng đơn thuê
create table if not exists public.orders (
  id text primary key,
  customer_name text not null,
  customer_phone text not null,
  rent_date date not null,
  due_date date not null,
  collateral_type text not null check (collateral_type in ('cash', 'cccd')),
  deposit_amount integer not null default 0,
  cccd_note text not null default '',
  status text not null default 'renting' check (status in ('booked', 'renting', 'returned')),
  returned_at timestamptz,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_rent_date on public.orders (rent_date desc);
create index if not exists idx_orders_status on public.orders (status);

-- 2. Bảng ảnh đính kèm theo đơn (có note trực tiếp trên từng ảnh)
create table if not exists public.order_photos (
  id text primary key,
  order_id text not null references public.orders(id) on delete cascade,
  note text not null default '',
  thumb_path text not null,
  full_path text not null,
  thumb_url text not null,
  full_url text not null,
  original_size_bytes integer not null default 0,
  compressed_size_bytes integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_order_photos_order_id on public.order_photos (order_id);

-- 3. Bật RLS + Policy cho ứng dụng nội bộ cửa hàng (không cần đăng nhập phức tạp)
alter table public.orders enable row level security;
alter table public.order_photos enable row level security;

drop policy if exists "Allow all orders" on public.orders;
create policy "Allow all orders"
  on public.orders
  for all
  using (true)
  with check (true);

drop policy if exists "Allow all order_photos" on public.order_photos;
create policy "Allow all order_photos"
  on public.order_photos
  for all
  using (true)
  with check (true);

-- 4. Tạo Storage Bucket lưu ảnh đã nén (public read để load cực nhanh trên cả điện thoại & máy tính)
insert into storage.buckets (id, name, public)
values ('rental-photos', 'rental-photos', true)
on conflict (id) do update set public = true;

-- Policy cho Storage Bucket `rental-photos`
drop policy if exists "Public read rental-photos" on storage.objects;
create policy "Public read rental-photos"
  on storage.objects
  for select
  using (bucket_id = 'rental-photos');

drop policy if exists "Allow upload rental-photos" on storage.objects;
create policy "Allow upload rental-photos"
  on storage.objects
  for insert
  with check (bucket_id = 'rental-photos');

drop policy if exists "Allow update rental-photos" on storage.objects;
create policy "Allow update rental-photos"
  on storage.objects
  for update
  using (bucket_id = 'rental-photos');

drop policy if exists "Allow delete rental-photos" on storage.objects;
create policy "Allow delete rental-photos"
  on storage.objects
  for delete
  using (bucket_id = 'rental-photos');
