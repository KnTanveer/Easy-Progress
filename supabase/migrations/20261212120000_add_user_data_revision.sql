alter table public.user_data
  add column revision bigint not null default 1
  check (revision > 0);

create function public.increment_user_data_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  return new;
end;
$$;

create trigger user_data_revision_update
before update on public.user_data
for each row
execute function public.increment_user_data_revision();
