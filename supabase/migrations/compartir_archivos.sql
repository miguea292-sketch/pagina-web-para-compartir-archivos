-- Espacio privado: sin políticas, solo la función (service role) puede acceder.
insert into storage.buckets (id, name, public, file_size_limit)
values ('compartir-archivos', 'compartir-archivos', false, 52428800)
on conflict (id) do nothing;

-- Intentos fallidos de contraseña, para frenar ataques por fuerza bruta.
create table public.compartir_intentos (
  id bigint generated always as identity primary key,
  ip text not null,
  fecha timestamptz not null default now()
);
create index compartir_intentos_ip_fecha on public.compartir_intentos (ip, fecha);
alter table public.compartir_intentos enable row level security;
revoke all on public.compartir_intentos from anon, authenticated;
grant select, insert, delete on public.compartir_intentos to service_role;
