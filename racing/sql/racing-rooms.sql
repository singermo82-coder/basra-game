-- Additive only: new table + 4 new functions for the racing game. Existing games and functions are untouched.
create table if not exists public.racing_rooms (
  code text primary key,
  data jsonb not null,
  v bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.racing_rooms enable row level security;

create or replace function public.racing_get(p_code text, p_since bigint default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare r public.racing_rooms;
begin
  if p_code !~ '^[A-Z0-9]{6}$' then return jsonb_build_object('ok', false, 'err', 'bad-code'); end if;
  select * into r from public.racing_rooms where code = p_code;
  if not found then return jsonb_build_object('ok', true, 'v', 0, 'data', null); end if;
  if p_since is not null and p_since = r.v then return jsonb_build_object('ok', true, 'v', r.v, 'same', true); end if;
  return jsonb_build_object('ok', true, 'v', r.v, 'data', r.data);
end $f$;

create or replace function public.racing_put(p_code text, p_data jsonb, p_expect bigint default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare n bigint;
begin
  if p_code !~ '^[A-Z0-9]{6}$' then return jsonb_build_object('ok', false, 'err', 'bad-code'); end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or length(p_data::text) > 100000 then
    return jsonb_build_object('ok', false, 'err', 'bad-data');
  end if;
  if p_expect is null or p_expect = 0 then
    delete from public.racing_rooms where updated_at < now() - interval '1 day';
    insert into public.racing_rooms(code, data) values (p_code, p_data) on conflict (code) do nothing;
    get diagnostics n = row_count;
    if n = 0 then return jsonb_build_object('ok', false, 'conflict', true); end if;
    return jsonb_build_object('ok', true, 'v', 1);
  end if;
  update public.racing_rooms set data = p_data, v = v + 1, updated_at = now()
    where code = p_code and v = p_expect returning v into n;
  if n is null then return jsonb_build_object('ok', false, 'conflict', true); end if;
  return jsonb_build_object('ok', true, 'v', n);
end $f$;

-- public room list: same table as the other games' lobbies (game = 'racing'); list and delete reuse the generic lobby_list / lobby_del
create or replace function public.racing_pub(p_code text, p_host text, p_seats integer, p_filled integer, p_opts jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
begin
  if p_code !~ '^[A-Z0-9]{6}$' then return jsonb_build_object('ok',false,'err','code'); end if;
  if p_seats < 2 or p_seats > 6 or p_filled < 0 or p_filled > p_seats then return jsonb_build_object('ok',false,'err','seats'); end if;
  if length(coalesce(p_opts::text,'')) > 600 then return jsonb_build_object('ok',false,'err','opts'); end if;
  if (select count(*) from lobby_rooms where game='racing' and updated_at > now() - interval '2 minutes') >= 60 and not exists (select 1 from lobby_rooms where game='racing' and code=p_code) then return jsonb_build_object('ok',false,'err','busy'); end if;
  insert into lobby_rooms(game,code,host_name,seats,filled,opts,updated_at) values('racing',p_code,left(coalesce(p_host,''),16),p_seats,p_filled,coalesce(p_opts,'{}'::jsonb),now())
  on conflict(game,code) do update set host_name=excluded.host_name, seats=excluded.seats, filled=excluded.filled, opts=excluded.opts, updated_at=now();
  return jsonb_build_object('ok',true);
end $f$;

grant execute on function public.racing_get(text,bigint), public.racing_put(text,jsonb,bigint), public.racing_pub(text,text,integer,integer,jsonb) to anon, authenticated;
