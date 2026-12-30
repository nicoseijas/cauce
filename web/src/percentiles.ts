/** Ubica un caudal entre los registrados para la misma época del año. */

export type Percentiles = {
  periodo: [number, number];
  paso_dias: number;
  semiventana_dias: number;
  percentiles: number[];
  estaciones: Record<string, {
    desde: number;
    hasta: number;
    /** porcentaje de días cuyo caudal DINAGUA marca como estimado o calculado */
    estimados_pct: number;
    /** un tramo cada `paso_dias` desde el 1 de enero; null si faltan años */
    tramos: ({ anios: number; min: number; max: number; p: number[] } | null)[];
  }>;
};

export type PosicionEstacional = {
  /** percentil inmediatamente por debajo del caudal; 0 si es menor que todos */
  desde: number;
  /** percentil inmediatamente por encima; 100 si supera a todos */
  hasta: number;
  frase: string;
  anios: number;
  periodo: [number, number];
  estimadosPct: number;
};

export async function cargarPercentiles(url: string): Promise<Percentiles | null> {
  try {
    const res = await fetch(url);
    return res.ok ? ((await res.json()) as Percentiles) : null;
  } catch {
    return null;
  }
}

function diaDelAnio(fechaMs: number): number {
  const [anio, mes, dia] = new Date(fechaMs)
    .toLocaleDateString("sv-SE", { timeZone: "America/Montevideo" }).split("-").map(Number);
  return (Date.UTC(anio, mes - 1, dia) - Date.UTC(anio, 0, 1)) / 86_400_000 + 1;
}

export function posicionEstacional(
  datos: Percentiles | null, id: string, fecha: string | null, caudal: number | null,
): PosicionEstacional | null {
  const estacion = datos?.estaciones[id];
  if (!datos || !estacion || !fecha || caudal == null) return null;
  const indice = Math.round((diaDelAnio(Date.parse(fecha)) - 1) / datos.paso_dias);
  const tramo = estacion.tramos[Math.min(indice, estacion.tramos.length - 1)];
  if (!tramo) return null;

  let desde = 0;
  let hasta = 100;
  datos.percentiles.forEach((p, i) => {
    if (tramo.p[i] < caudal) desde = p;
    if (tramo.p[i] > caudal && hasta === 100) hasta = p;
  });
  const frase = caudal > tramo.max ? "por encima del máximo registrado"
    : caudal < tramo.min ? "por debajo del mínimo registrado"
    : desde >= 50 ? `más alto que el ${desde} % de los registros`
    : hasta <= 50 ? `más bajo que el ${100 - hasta} % de los registros`
    : "cerca del valor central";
  return {
    desde, hasta, frase,
    anios: tramo.anios,
    periodo: [estacion.desde, estacion.hasta],
    estimadosPct: estacion.estimados_pct,
  };
}

export function textoPercentil({ desde, hasta }: PosicionEstacional): string {
  return desde === 0 ? `< ${hasta}` : hasta === 100 ? `> ${desde}` : `${desde} a ${hasta}`;
}
