-- SIN USO: se creó para puntos de embarque por salida y se cambió por carga
-- manual en cada pasajero. Queda acá porque la columna ya existe en la base.
alter table servicios
  add column embarques jsonb not null default '[]'::jsonb;
