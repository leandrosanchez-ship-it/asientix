-- Una sola fila donde /api/cron/keepalive anota cuándo lo llamaron, para poder
-- saber si el cron de Vercel realmente corre todos los días (los logs de
-- Vercel Hobby duran 1 hora, no sirven para ver el historial).
create table keepalive (
  id            integer primary key default 1 check (id = 1),
  ultimo_ping   timestamptz not null default now(),
  ultimo_cron   timestamptz
);

-- Sin policies: solo el service role (que ignora RLS) lee y escribe.
alter table keepalive enable row level security;
