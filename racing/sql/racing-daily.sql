-- Daily challenge streak, additive only: one new table + one new function.
-- Nothing here touches the earn functions, the rooms, the lobbies or any other game.
create table if not exists public.racing_daily (
  code text primary key,
  streak integer not null default 0,
  best integer not null default 0,
  total integer not null default 0,
  last_day date,
  updated_at timestamptz not null default now()
);
alter table public.racing_daily enable row level security;

-- p_day null  -> read only, returns the streak that is live right now
-- p_day today -> counts that day once; yesterday continues the streak, a gap restarts it at 1
create or replace function public.racing_daily(p_code text, p_day date default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare r public.racing_daily; today date;
begin
  if p_code !~ '^[A-Z0-9]{4,16}$' then return jsonb_build_object('ok', false, 'err', 'bad-code'); end if;
  today := (now() at time zone 'Africa/Cairo')::date;
  if p_day is not null and p_day <> today then return jsonb_build_object('ok', false, 'err', 'bad-day'); end if;
  insert into public.racing_daily(code) values (p_code) on conflict (code) do nothing;
  select * into r from public.racing_daily where code = p_code for update;
  if p_day is not null and r.last_day is distinct from p_day then
    r.streak := case when r.last_day = p_day - 1 then r.streak + 1 else 1 end;
    r.best := greatest(r.best, r.streak);
    r.total := r.total + 1;
    r.last_day := p_day;
    update public.racing_daily set streak = r.streak, best = r.best, total = r.total, last_day = r.last_day, updated_at = now() where code = p_code;
  end if;
  return jsonb_build_object('ok', true, 'day', today,
    'streak', case when r.last_day is null then 0 when r.last_day >= today - 1 then r.streak else 0 end,
    'done', r.last_day = today, 'last', r.last_day, 'best', r.best, 'total', r.total);
end $f$;

grant execute on function public.racing_daily(text,date) to anon, authenticated;
