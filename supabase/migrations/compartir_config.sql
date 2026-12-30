-- Contraseña compartida: solo sal y hash (PBKDF2-SHA256, 100 000 iteraciones). Una única fila.
create table public.compartir_config (
  id boolean primary key default true check (id),
  clave_sal text not null,
  clave_hash text not null
);
alter table public.compartir_config enable row level security;
revoke all on public.compartir_config from anon, authenticated;
grant select on public.compartir_config to service_role;
