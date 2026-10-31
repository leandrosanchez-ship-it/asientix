// Tipos compartidos — reflejan 1:1 el esquema de supabase/migrations/0001_init.sql.
// Mientras no hay conexión real a Supabase, las pantallas se alimentan de
// src/lib/mock-data.ts usando estos mismos tipos, para que el swap a datos
// reales (reemplazar el import) no toque los componentes.

export type Rol = "superadmin" | "admin" | "vendedor";

export type Pantalla =
  | "salidas"
  | "clientes"
  | "cobros"
  | "caja"
  | "reportes"
  | "tareas"
  | "mensajes"
  | "proveedores";

export interface Usuario {
  id: string;
  agenciaId: string | null;
  nombre: string;
  email: string;
  rol: Rol;
  permisos: Pantalla[];
  activo: boolean;
}

export interface Agencia {
  id: string;
  nombre: string;
  ciudad: string;
  activo: boolean;
}

export interface Hotel {
  id: string;
  agenciaId: string;
  nombre: string;
  contacto: string;
  telefono: string;
  direccion: string;
}

export interface AsistenciaViajero {
  id: string;
  agenciaId: string;
  nombre: string;
  contacto: string;
  telefono: string;
  topeCoberturaMoneda: Moneda | null;
  topeCoberturaMonto: number | null;
}

export interface Coordinador {
  id: string;
  agenciaId: string;
  nombre: string;
  apellido: string;
  telefono: string;
}

export interface Transporte {
  id: string;
  agenciaId: string;
  nombre: string;
  contacto: string;
}

export interface Observacion {
  id: string;
  agenciaId: string;
  titulo: string;
  texto: string;
}

export type TipoHabitacion =
  | "single"
  | "doble"
  | "triple"
  | "cuadruple"
  | "matrimonial"
  | "matrimonial_1"
  | "matrimonial_2"
  | "quintuple";

export type RegimenComida = "desayuno" | "media_pension" | "pension_completa";

export interface Servicio {
  id: string;
  agenciaId: string;
  origen: string;
  destino: string;
  fecha: string; // ISO date
  hora: string; // HH:mm
  tipoCoche: string;
  unidad: string;
  precioPasaje: number | null; // null = todavía sin definir, se carga al vender cada asiento
  moneda: Moneda;
  incluyeHotel: boolean;
  hotelId: string | null;
  tiposHabitacionDisponibles: TipoHabitacion[];
  cantidadHabitaciones: number | null;
  incluyeAsistencia: boolean;
  asistenciaId: string | null;
  incluyeExcursion: boolean;
  excursionObservaciones: string;
  coordinadorId: string | null;
  transporteId: string | null;
  observacionesIds: string[];
  esquema?: number | null; // esquema de butacas del piso superior (1, 2 o 3)
}

export type PisoAsiento = "superior" | "inferior";
export type EstadoAsiento = "libre" | "ocupado" | "pendiente";

export interface Asiento {
  id: string;
  servicioId: string;
  numero: number;
  piso: PisoAsiento;
  estado: EstadoAsiento;
}

export interface Cliente {
  id: string;
  agenciaId: string;
  nombre: string;
  apellido: string;
  dni: string;
  nacimiento: string | null;
  telefono: string;
  email: string;
  localidad: string;
  emerNombre: string;
  emerTelefono: string;
  emerParentesco: string;
  obraSocial: string;
  obraSocialNro: string;
}

export interface Reserva {
  id: string;
  agenciaId: string;
  servicioId: string;
  habitacionTipo: TipoHabitacion | null;
  regimenComida: RegimenComida | null;
  vendedorId: string | null;
  codigoValidacion: string;
}

export interface ReservaPasajero {
  id: string;
  reservaId: string;
  asientoId: string;
  clienteId: string;
  esResponsable: boolean;
  precio: number;
  embarque: string;
}

export type MedioPago = "efectivo" | "transferencia" | "tarjeta";
export type Moneda = "ARS" | "USD";

export interface Pago {
  id: string;
  reservaPasajeroId: string;
  monto: number;
  medioPago: MedioPago;
  moneda: Moneda | null; // solo aplica si medioPago === "efectivo"
  fecha: string;
}

/** Lo que se cobra al cerrar una reserva grupal — un solo cobro para todo el grupo. */
export interface CobroInicial {
  montoAbonado: number;
  medioPago: MedioPago;
  moneda: Moneda | null;
}
