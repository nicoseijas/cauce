import { categoriaAnomalia, type CategoriaAnomalia } from "./estado";

export type FactorDiario = {
  factor: number;
  estacion: string;
  insumo_clasificacion: "observado" | "pronosticado";
  fecha_insumo: string | null;
};

export type ResumenDiario = {
  generado: string;
  estaciones: Record<string, { lat: number; lon: number }>;
  /** fecha local (AAAA-MM-DD) → último estado publicado ese día */
  dias: Record<string, { generado: string; cursos: Record<string, FactorDiario> }>;
};

export async function cargarResumenDiario(url: string): Promise<ResumenDiario | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as ResumenDiario;
  } catch {
    return null;
  }
}

/** Calendario continuo entre el primer y el último día, con los huecos dentro. */
export function calendario(resumen: ResumenDiario): string[] {
  const conDatos = Object.keys(resumen.dias);
  const fechas: string[] = [];
  const fin = Date.parse(conDatos[conDatos.length - 1]);
  for (let t = Date.parse(conDatos[0]); t <= fin; t += 86_400_000) {
    fechas.push(new Date(t).toISOString().slice(0, 10));
  }
  return fechas;
}

export function contarCursos(
  cursos: Record<string, FactorDiario>,
): Record<CategoriaAnomalia, number> & { total: number } {
  const n = { encima: 0, habitual: 0, debajo: 0, total: 0 };
  for (const { factor } of Object.values(cursos)) {
    n[categoriaAnomalia(factor)]++;
    n.total++;
  }
  return n;
}

/** El pipeline acota el factor a [0,05; 20]: los extremos son cotas, no medidas. */
export function textoFactor(factor: number): string {
  const decimales = factor < 1 ? 2 : 1;
  const valor = factor.toLocaleString("es-UY", {
    minimumFractionDigits: decimales, maximumFractionDigits: decimales,
  });
  return `${factor <= 0.05 ? "≤" : factor >= 20 ? "≥" : ""}${valor}×`;
}

export function nombreCurso(curso: string): string {
  return curso.replace(/^Ao\./, "Arroyo").replace(/^Cda\./, "Cañada");
}

export function fechaLarga(fecha: string): string {
  return new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-UY", {
    day: "numeric", month: "long", timeZone: "UTC",
  });
}

export function fechaBreve(fecha: string): string {
  return new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-UY", {
    day: "numeric", month: "short", timeZone: "UTC",
  }).replace(".", "");
}
