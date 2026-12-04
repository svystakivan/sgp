-- SVYSTAK Garden Plants: стартова схема спільної БД Supabase
create table if not exists public.plants (
 id uuid primary key default gen_random_uuid(),
 name text not null, latin_name text, plant_type text not null check (plant_type in ('Хвойні','Листяні')),
 location text not null check (location in ('Поле','Майданчик','Теплиця','Мультипалети')),
 pot text, height text, quantity integer not null default 0 check(quantity >= 0),
 cost numeric(12,2) not null default 0, sale_price numeric(12,2) not null default 0,
 min_quantity integer not null default 10, created_at timestamptz not null default now()
);
create table if not exists public.customers (
 id uuid primary key default gen_random_uuid(), name text not null, phone text, customer_code text,
 created_at timestamptz not null default now()
);
create table if not exists public.sales (
 id uuid primary key default gen_random_uuid(), invoice_no text not null unique,
 customer_id uuid references public.customers(id) on delete set null,
 customer_name text, contact text, ttn text, sale_date date not null default current_date,
 total numeric(12,2) not null default 0, cost_total numeric(12,2) not null default 0,
 created_at timestamptz not null default now()
);
create table if not exists public.sale_items (
 id uuid primary key default gen_random_uuid(), sale_id uuid not null references public.sales(id) on delete cascade,
 plant_id uuid references public.plants(id) on delete set null, plant_name text not null,
 quantity integer not null check(quantity > 0), unit_price numeric(12,2) not null,
 unit_cost numeric(12,2) not null default 0
);
create table if not exists public.stock_movements (
 id uuid primary key default gen_random_uuid(), plant_id uuid references public.plants(id) on delete set null,
 movement_type text not null check(movement_type in ('inventory','sale','receipt','adjustment')),
 quantity_delta integer not null, note text, created_at timestamptz not null default now()
);
-- Enable RLS. Add authenticated-user policies only after creating the staff/auth model.
alter table public.plants enable row level security;
alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.stock_movements enable row level security;
-- No public policies are intentionally created: configure policies for authenticated staff before production use.
