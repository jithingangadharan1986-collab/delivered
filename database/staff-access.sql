-- Lets a company's owner approve staff on the booking desk. Run it after schema.sql.
-- People ask for access on the desk. Only the owner sees who asked, and only the owner
-- can approve, decline or remove them.
alter table public.partner_staff add column is_owner boolean not null default false;

create table public.staff_requests (
  user_id uuid not null default auth.uid() references neon_auth."user" on delete cascade,
  partner_id text not null references public.partners on delete cascade,
  asked_at timestamptz not null default now(),
  primary key (user_id, partner_id)
);
create index staff_requests_partner on public.staff_requests (partner_id);
alter table public.staff_requests enable row level security;
revoke all on public.staff_requests from anonymous, authenticated;
grant select on public.staff_requests to authenticated;
grant insert (partner_id) on public.staff_requests to authenticated;
create policy "People see their own request" on public.staff_requests for select to authenticated using (user_id = (select auth.uid()));
create policy "People ask for themselves" on public.staff_requests for insert to authenticated with check (user_id = (select auth.uid()));

create function private.is_owner(company text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partner_staff s where s.user_id = (select auth.uid()) and s.partner_id = company and s.is_owner)
$$;
revoke all on function private.is_owner(text) from public;

-- Everyone on the company's staff, and everyone waiting. Empty for anyone but the owner.
create function public.staff_list(company text) returns table (person uuid, email text, standing text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email, x.standing, x.since
  from (select s.user_id, case when s.is_owner then 'owner' else 'staff' end as standing, s.added_at as since
          from public.partner_staff s where s.partner_id = company
        union all
        select r.user_id, 'waiting', r.asked_at
          from public.staff_requests r
         where r.partner_id = company
           and not exists (select 1 from public.partner_staff s where s.user_id = r.user_id and s.partner_id = company)) x
  join neon_auth."user" u on u.id = x.user_id
  where private.is_owner(company)
  order by x.since
$$;

-- Approve someone who asked.
create function public.approve_staff(company text, someone uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner(company) then
    raise exception 'Only the owner can approve staff.' using errcode = 'P0001';
  end if;
  delete from public.staff_requests r where r.partner_id = company and r.user_id = someone;
  if not found then
    raise exception 'That request is no longer waiting.' using errcode = 'P0001';
  end if;
  insert into public.partner_staff (user_id, partner_id) values (someone, company) on conflict do nothing;
end $$;

-- Decline someone who asked, or remove someone from the staff. Never the owner.
create function public.remove_staff(company text, someone uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner(company) then
    raise exception 'Only the owner can remove staff.' using errcode = 'P0001';
  end if;
  delete from public.staff_requests r where r.partner_id = company and r.user_id = someone;
  delete from public.partner_staff s where s.partner_id = company and s.user_id = someone and not s.is_owner;
end $$;
revoke all on function public.staff_list(text), public.approve_staff(text, uuid), public.remove_staff(text, uuid) from public, anonymous;
grant execute on function public.staff_list(text), public.approve_staff(text, uuid), public.remove_staff(text, uuid) to authenticated;

-- To set a company's owner, after they create an account on its booking desk:
--   select private.set_owner('person@example.com', 'southline');
create function private.set_owner(email_address text, company text) returns text
language plpgsql security definer set search_path = '' as $$
declare person uuid;
begin
  select u.id into person from neon_auth."user" u where lower(u.email) = lower(trim(email_address));
  if person is null then
    return 'No account uses that email. Create it on the booking desk first.';
  end if;
  insert into public.partner_staff (user_id, partner_id, is_owner) values (person, company, true)
    on conflict (user_id, partner_id) do update set is_owner = true;
  delete from public.staff_requests r where r.user_id = person and r.partner_id = company;
  return 'Done. ' || email_address || ' is now an owner of ' || company || '.';
end $$;
revoke all on function private.set_owner(text, text) from public, anonymous, authenticated;
