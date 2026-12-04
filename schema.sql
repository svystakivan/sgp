-- SVYSTAK Garden Plants CMS v1.0
-- Run this script in Supabase SQL Editor using the project owner account.
-- The browser app uses only the public anon/publishable key. Never expose service_role.

create extension if not exists pgcrypto;

create table if not exists public.plant_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  latin_name text,
  plant_group text not null default 'Хвойні' check (plant_group in ('Хвойні','Листяні')),
  location text not null check (location in ('Поле','Майданчик','Теплиця')),
  container text,
  height text,
  quantity integer not null default 0 check (quantity >= 0),
  sale_price numeric(12,2) not null default 0 check (sale_price >= 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  customer_number text,
  full_name text not null,
  phone text,
  email text,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  sale_date date not null default current_date,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text,
  customer_number text,
  customer_phone text,
  ttn text,
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  plant_item_id uuid references public.plant_items(id) on delete set null,
  plant_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0)
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  plant_item_id uuid references public.plant_items(id) on delete set null,
  plant_name text not null,
  movement_date date not null default current_date,
  movement_type text not null check (movement_type in ('inventory','in','out','adjust','sale')),
  quantity_delta integer not null,
  balance_after integer not null,
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

alter table public.plant_items enable row level security;
alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_lines enable row level security;
alter table public.stock_movements enable row level security;

-- Shared workspace: any authenticated member of this Supabase project can access the same nursery data.
do $$
declare t text;
begin
  foreach t in array array['plant_items','customers','sales','sale_lines','stock_movements'] loop
    execute format('drop policy if exists "authenticated shared access" on public.%I',t);
    execute format('create policy "authenticated shared access" on public.%I for all to authenticated using (true) with check (true)',t);
  end loop;
end $$;

create or replace function public.adjust_stock(
  p_item_id uuid,
  p_movement_type text,
  p_quantity_value integer,
  p_note text default null
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare v_item public.plant_items%rowtype; v_delta integer; v_new integer;
begin
  select * into v_item from public.plant_items where id=p_item_id for update;
  if not found then raise exception 'Позицію не знайдено'; end if;
  if p_movement_type='inventory' then v_delta:=p_quantity_value-v_item.quantity;
  elsif p_movement_type='in' then v_delta:=p_quantity_value;
  elsif p_movement_type='out' then v_delta:=-p_quantity_value;
  elsif p_movement_type='adjust' then v_delta:=p_quantity_value;
  else raise exception 'Невідомий тип операції'; end if;
  v_new:=v_item.quantity+v_delta;
  if v_new<0 then raise exception 'Недостатній залишок'; end if;
  update public.plant_items set quantity=v_new,updated_at=now() where id=p_item_id;
  insert into public.stock_movements(plant_item_id,plant_name,movement_type,quantity_delta,balance_after,note,created_by)
  values(p_item_id,v_item.name,p_movement_type,v_delta,v_new,p_note,auth.uid());
end $$;

create or replace function public.create_sale(
  p_invoice_number text,
  p_sale_date date,
  p_customer_id uuid default null,
  p_customer_name text default null,
  p_customer_number text default null,
  p_customer_phone text default null,
  p_ttn text default null,
  p_note text default null,
  p_lines jsonb default '[]'::jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare v_sale_id uuid; v_line jsonb; v_item public.plant_items%rowtype;
        v_qty integer; v_price numeric(12,2); v_new integer;
begin
  if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then
    raise exception 'Додайте позиції до накладної';
  end if;
  insert into public.sales(invoice_number,sale_date,customer_id,customer_name,customer_number,customer_phone,ttn,note,created_by)
  values(p_invoice_number,p_sale_date,p_customer_id,p_customer_name,p_customer_number,p_customer_phone,p_ttn,p_note,auth.uid())
  returning id into v_sale_id;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select * into v_item from public.plant_items
      where id=(v_line->>'plant_item_id')::uuid for update;
    if not found then raise exception 'Позицію не знайдено'; end if;
    v_qty:=(v_line->>'quantity')::integer;
    v_price:=(v_line->>'unit_price')::numeric;
    if v_qty<=0 or v_price<0 then raise exception 'Некоректна кількість або ціна'; end if;
    if v_item.quantity<v_qty then raise exception 'Недостатній залишок для позиції: %',v_item.name; end if;
    v_new:=v_item.quantity-v_qty;
    update public.plant_items set quantity=v_new,updated_at=now() where id=v_item.id;
    insert into public.sale_lines(sale_id,plant_item_id,plant_name,quantity,unit_price)
      values(v_sale_id,v_item.id,v_item.name,v_qty,v_price);
    insert into public.stock_movements(plant_item_id,plant_name,movement_type,quantity_delta,balance_after,note,created_by)
      values(v_item.id,v_item.name,'sale',-v_qty,v_new,'Продаж '||p_invoice_number,auth.uid());
  end loop;
  return v_sale_id;
end $$;

grant usage on schema public to authenticated;
grant select,insert,update,delete on public.plant_items,public.customers,public.sales,public.sale_lines,public.stock_movements to authenticated;
grant execute on function public.adjust_stock(uuid,text,integer,text) to authenticated;
grant execute on function public.create_sale(text,date,uuid,text,text,text,text,text,jsonb) to authenticated;
