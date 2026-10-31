-- Esquema de butacas del piso superior (1, 2 o 3 — ver src/lib/seat-layout.ts).
-- Con la numeración desde 01 en los tres esquemas, el 1 y el 2 quedan con las
-- mismas butacas numeradas y ya no se pueden distinguir por los números: hay
-- que guardarlo. Nullable: los servicios existentes quedan sin valor (la app
-- los trata como esquema 1, o como numeración histórica si su butaca 1 está
-- en el piso inferior).
alter table servicios
  add column esquema smallint check (esquema in (1, 2, 3));
