-- For Neon, with its sign-in service and Data API switched on, and no default grants.
-- Delivered and its two transport partners. Each company has its own bookings table, and
-- its staff can read only that one. A shipper can read only their own bookings.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- The transport companies, and the space on their trucks by weekday (0 is Sunday).
create table public.partners (
  id text primary key check (id ~ '^[a-z]{3,30}$'),
  name text not null,
  counts_space boolean not null default false
);
comment on column public.partners.counts_space is 'When true, bookings use up the free space shown. Off, so the demo can be repeated.';
create table public.partner_space (
  partner_id text not null references public.partners on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  free_kg integer not null check (free_kg >= 0),
  primary key (partner_id, weekday)
);
create table public.partner_staff (
  user_id uuid not null references neon_auth."user" on delete cascade,
  partner_id text not null references public.partners on delete cascade,
  added_at timestamptz not null default now(),
  primary key (user_id, partner_id)
);
create index partner_staff_partner on public.partner_staff (partner_id);

insert into public.partners (id, name) values ('southline', 'Southline Surface'), ('quickaxle', 'Quickaxle Express');
insert into public.partner_space (partner_id, weekday, free_kg)
select 'southline', i - 1, kg from unnest(array[0, 2500, 1800, 1200, 2500, 900, 1600]) with ordinality as t(kg, i)
union all
select 'quickaxle', i - 1, kg from unnest(array[400, 800, 800, 800, 800, 800, 800]) with ordinality as t(kg, i);

-- One bookings table for each transport company.
create table public.southline_bookings (
  reference text primary key check (reference ~ '^SL-[0-9]{5}$'),
  route text not null check (char_length(route) between 3 and 80),
  goods text not null check (char_length(goods) between 2 and 80),
  weight_kg integer not null check (weight_kg between 50 and 5000),
  price integer not null check (price between 100 and 10000000),
  pickup_date date not null,
  deliver_date date not null,
  delivery text not null check (char_length(delivery) between 3 and 100),
  via text not null check (char_length(via) <= 100),
  contact_name text not null check (char_length(contact_name) between 1 and 80),
  phone text not null check (char_length(phone) between 10 and 16),
  pickup_address text not null check (char_length(pickup_address) between 8 and 200),
  drop_address text not null check (char_length(drop_address) between 8 and 200),
  created_at timestamptz not null default now(),
  check (deliver_date >= pickup_date)
);
create table public.quickaxle_bookings (
  reference text primary key check (reference ~ '^QX-[0-9]{5}$'),
  route text not null check (char_length(route) between 3 and 80),
  goods text not null check (char_length(goods) between 2 and 80),
  weight_kg integer not null check (weight_kg between 5 and 800),
  price integer not null check (price between 100 and 10000000),
  pickup_date date not null,
  deliver_date date not null,
  delivery text not null check (char_length(delivery) between 3 and 100),
  via text not null check (char_length(via) <= 100),
  contact_name text not null check (char_length(contact_name) between 1 and 80),
  phone text not null check (char_length(phone) between 10 and 16),
  pickup_address text not null check (char_length(pickup_address) between 8 and 200),
  drop_address text not null check (char_length(drop_address) between 8 and 200),
  created_at timestamptz not null default now(),
  check (deliver_date >= pickup_date)
);
create index southline_bookings_day on public.southline_bookings (pickup_date);
create index southline_bookings_made on public.southline_bookings (created_at);
create index quickaxle_bookings_day on public.quickaxle_bookings (pickup_date);
create index quickaxle_bookings_made on public.quickaxle_bookings (created_at);

-- Delivered's own accounts and each shipper's list.
create table public.shippers (
  user_id uuid primary key default auth.uid() references neon_auth."user" on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  company text not null default '' check (char_length(company) <= 80),
  created_at timestamptz not null default now()
);
create table public.delivered_bookings (
  shipper_id uuid not null default auth.uid() references neon_auth."user" on delete cascade,
  booking_number text not null check (booking_number ~ '^[A-Z]{2}-[0-9]{5}$'),
  carrier text not null check (char_length(carrier) between 1 and 60),
  route text not null check (char_length(route) between 3 and 80),
  goods text not null check (char_length(goods) between 2 and 80),
  weight_kg integer not null check (weight_kg between 1 and 100000),
  price_text text not null check (char_length(price_text) between 1 and 20),
  pickup text not null check (char_length(pickup) between 1 and 40),
  delivery text not null check (char_length(delivery) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (shipper_id, booking_number)
);

-- Is the person signed in on this company's staff?
create function private.is_staff(company text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partner_staff s where s.user_id = (select auth.uid()) and s.partner_id = company)
$$;
revoke all on function private.is_staff(text) from public;
grant execute on function private.is_staff(text) to authenticated;

-- Checks every new booking: the date, the space when it is counted, and a daily cap that
-- stops a flood of made-up bookings.
create function private.check_booking() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  company text := tg_argv[0];
  today date := (now() at time zone 'Asia/Kolkata')::date;
  counted boolean;
  space integer;
  taken integer;
  made integer;
begin
  if new.pickup_date <= today or new.pickup_date > today + 31 then
    raise exception 'The pickup day must be within the next 30 days.' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(company));
  execute pg_catalog.format('select count(*) from public.%I where created_at > now() - interval ''1 day''', tg_table_name) into made;
  if made >= 300 then
    raise exception 'This demo has reached its limit of bookings for one day.' using errcode = 'P0001';
  end if;
  select p.counts_space into counted from public.partners p where p.id = company;
  if counted then
    select s.free_kg into space from public.partner_space s where s.partner_id = company and s.weekday = extract(dow from new.pickup_date);
    execute pg_catalog.format('select coalesce(sum(weight_kg), 0) from public.%I where pickup_date = $1', tg_table_name) into taken using new.pickup_date;
    if new.weight_kg > coalesce(space, 0) - taken then
      raise exception 'Only % kg is still free on that day.', greatest(coalesce(space, 0) - taken, 0) using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.check_booking() from public;
create trigger check_booking before insert on public.southline_bookings for each row execute function private.check_booking('southline');
create trigger check_booking before insert on public.quickaxle_bookings for each row execute function private.check_booking('quickaxle');

-- For the websites' price rules: the weight booked for each day, with nothing about who
-- booked it. Empty while a company does not count bookings.
create function public.booked_space(company text) returns table (day date, kg bigint)
language sql stable security definer set search_path = '' as $$
  select b.pickup_date, sum(b.weight_kg)
  from (select pickup_date, weight_kg from public.southline_bookings where company = 'southline'
        union all
        select pickup_date, weight_kg from public.quickaxle_bookings where company = 'quickaxle') b
  where b.pickup_date > (now() at time zone 'Asia/Kolkata')::date
    and (select p.counts_space from public.partners p where p.id = company)
  group by b.pickup_date
$$;
revoke all on function public.booked_space(text) from public;
grant execute on function public.booked_space(text) to anonymous, authenticated;

-- To put someone on a company's staff, after they create an account on its booking desk:
--   select private.add_staff('person@example.com', 'southline');
create function private.add_staff(email_address text, company text) returns text
language plpgsql security definer set search_path = '' as $$
declare person uuid;
begin
  select u.id into person from neon_auth."user" u where lower(u.email) = lower(trim(email_address));
  if person is null then
    return 'No account uses that email. Create it on the booking desk first.';
  end if;
  insert into public.partner_staff (user_id, partner_id) values (person, company) on conflict do nothing;
  return 'Done. ' || email_address || ' can now see every booking for ' || company || '.';
end $$;
revoke all on function private.add_staff(text, text) from public, anonymous, authenticated;

-- Who may do what. Nothing is allowed unless a line below allows it.
alter table public.partners enable row level security;
alter table public.partner_space enable row level security;
alter table public.partner_staff enable row level security;
alter table public.southline_bookings enable row level security;
alter table public.quickaxle_bookings enable row level security;
alter table public.shippers enable row level security;
alter table public.delivered_bookings enable row level security;
revoke all on public.partners, public.partner_space, public.partner_staff, public.southline_bookings, public.quickaxle_bookings, public.shippers, public.delivered_bookings from anonymous, authenticated;

grant select on public.partner_staff to authenticated;
create policy "Staff see their own membership" on public.partner_staff for select to authenticated using (user_id = (select auth.uid()));

grant select on public.partners to authenticated;
grant update (counts_space) on public.partners to authenticated;
create policy "Staff see their company" on public.partners for select to authenticated using ((select private.is_staff(id)));
create policy "Staff change their company's setting" on public.partners for update to authenticated using ((select private.is_staff(id))) with check ((select private.is_staff(id)));

grant insert (reference, route, goods, weight_kg, price, pickup_date, deliver_date, delivery, via, contact_name, phone, pickup_address, drop_address)
  on public.southline_bookings, public.quickaxle_bookings to anonymous, authenticated;
grant select, delete on public.southline_bookings, public.quickaxle_bookings to authenticated;
create policy "Anyone can book" on public.southline_bookings for insert to anonymous, authenticated with check (true);
create policy "Anyone can book" on public.quickaxle_bookings for insert to anonymous, authenticated with check (true);
create policy "Southline staff read bookings" on public.southline_bookings for select to authenticated using ((select private.is_staff('southline')));
create policy "Southline staff clear bookings" on public.southline_bookings for delete to authenticated using ((select private.is_staff('southline')));
create policy "Quickaxle staff read bookings" on public.quickaxle_bookings for select to authenticated using ((select private.is_staff('quickaxle')));
create policy "Quickaxle staff clear bookings" on public.quickaxle_bookings for delete to authenticated using ((select private.is_staff('quickaxle')));

grant select on public.shippers to authenticated;
grant insert (name, company), update (name, company) on public.shippers to authenticated;
create policy "Shippers read their profile" on public.shippers for select to authenticated using (user_id = (select auth.uid()));
create policy "Shippers add their profile" on public.shippers for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Shippers change their profile" on public.shippers for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, delete on public.delivered_bookings to authenticated;
grant insert (booking_number, carrier, route, goods, weight_kg, price_text, pickup, delivery) on public.delivered_bookings to authenticated;
create policy "Shippers read their bookings" on public.delivered_bookings for select to authenticated using (shipper_id = (select auth.uid()));
create policy "Shippers save their bookings" on public.delivered_bookings for insert to authenticated with check (shipper_id = (select auth.uid()));
create policy "Shippers clear their bookings" on public.delivered_bookings for delete to authenticated using (shipper_id = (select auth.uid()));
