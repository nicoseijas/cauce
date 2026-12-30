import type { Punto } from "./grafico";

export type EstadisticasSerie = {
  ultimo: Punto;
  maximo: Punto;
  minimo: Punto;
  /** mediana de las lecturas, sin ponderar por el tiempo entre ellas */
  mediana: number;
  /** promedio diario desde la última lectura anterior en al menos 20 horas */
  cambio: { porDia: number; dias: number } | null;
  huecoMaximoDias: number;
};

const DIA_S = 86_400;
const LAPSO_MINIMO_S = 20 * 3600;

export function cambioDiario(puntos: Punto[]): EstadisticasSerie["cambio"] {
  const ultimo = puntos[puntos.length - 1];
  const previos = puntos.filter(([t]) => ultimo[0] - t >= LAPSO_MINIMO_S);
  if (!previos.length) return null;
  const referencia = previos[previos.length - 1];
  const dias = (ultimo[0] - referencia[0]) / DIA_S;
  return { porDia: (ultimo[1] - referencia[1]) / dias, dias };
}

/** `puntos` tiene al menos una lectura y viene ordenado por fecha. */
export function resumirSerie(puntos: Punto[]): EstadisticasSerie {
  const valores = puntos.map(([, v]) => v).sort((a, b) => a - b);
  const medio = valores.length >> 1;
  return {
    ultimo: puntos[puntos.length - 1],
    maximo: puntos.reduce((a, b) => (b[1] > a[1] ? b : a)),
    minimo: puntos.reduce((a, b) => (b[1] < a[1] ? b : a)),
    mediana: valores.length % 2 ? valores[medio] : (valores[medio - 1] + valores[medio]) / 2,
    cambio: cambioDiario(puntos),
    huecoMaximoDias: Math.max(0, ...puntos.slice(1).map(([t], i) => (t - puntos[i][0]) / DIA_S)),
  };
}
