/** Situación en palabras: la conclusión antes del mapa.
 *
 * Solo enuncia lo que los datos sostienen: un día sin datos se dice, y un
 * estado vencido se redacta en pasado.
 */

import {
  antiguedadEstadoHoras,
  estadoVigente,
  fuentesConProblemas,
  redondearHoras,
  type Estado,
  type EstacionINA,
} from "./estado";
import { avisosDeLluvia, localidadesActivas } from "./creciente";
import { informeVigente, resumirInforme, type InformeSinae } from "./afectaciones";
import { contarCursos, fechaLarga, type FactorDiario } from "./resumen-diario";

export function escapar(t: string): string {
  return t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export const num = (v: number, decimales: number) => v.toLocaleString("es-UY", {
  minimumFractionDigits: decimales, maximumFractionDigits: decimales,
});

export function enumerar(nombres: string[]): string {
  if (nombres.length < 2) return nombres.join("");
  const ultimo = nombres[nombres.length - 1];
  return `${nombres.slice(0, -1).join(", ")} ${/^h?i/i.test(ultimo) ? "e" : "y"} ${ultimo}`;
}

export function pintarSello(estado: Estado | null): void {
  const sello = document.getElementById("sello")!;
  const horas = estado && antiguedadEstadoHoras(estado);
  if (!estado || horas == null) {
    sello.className = "vencido";
    sello.textContent = "Sin archivo de estado: se muestran valores de referencia";
    return;
  }
  const fecha = new Date(estado.generado).toLocaleString("es-UY", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    timeZone: "America/Montevideo",
  });
  const vigente = estadoVigente(estado);
  sello.className = vigente ? "" : "vencido";
  sello.innerHTML = vigente
    ? `Actualizado el <b>${escapar(fecha)}</b>`
    : `Sin actualizar desde hace <b>${escapar(redondearHoras(horas))}</b>`;
}

export function pintarTitular(opts: {
  fecha: string;
  cursos: Record<string, FactorDiario> | null;
  esPresente: boolean;
  inicio: { fecha: string; cursos: Record<string, FactorDiario> };
}): void {
  const titular = document.getElementById("titular")!;
  const subtitulo = document.getElementById("subtitulo")!;
  const { fecha, cursos, esPresente, inicio } = opts;
  if (!cursos) {
    titular.textContent = `Sin datos del ${fechaLarga(fecha)}`;
    subtitulo.textContent =
      "Cauce no registró ningún estado ese día. El hueco no se rellena con estimaciones.";
    return;
  }
  const n = contarCursos(cursos);
  const verbo = esPresente ? "están" : "estaban";
  if (n.total === 0) {
    titular.textContent = "Ningún río tiene una medición vigente para comparar con su media";
  } else if (n.encima === 0 && n.debajo === 0) {
    titular.textContent = `Los ríos medidos ${verbo} cerca de su caudal medio`;
  } else if (n.encima === n.debajo) {
    titular.textContent =
      `${n.encima} de ${n.total} ríos medidos ${verbo} por encima de su caudal medio y otros tantos, por debajo`;
  } else {
    const encima = n.encima > n.debajo;
    titular.textContent =
      `${encima ? n.encima : n.debajo} de ${n.total} ríos medidos ${verbo} ` +
      `por ${encima ? "encima" : "debajo"} de su caudal medio`;
  }
  if (esPresente) {
    const i = contarCursos(inicio.cursos);
    subtitulo.textContent =
      `El ${fechaLarga(inicio.fecha)} había ${i.encima} por encima y ${i.debajo} por debajo, ` +
      `de ${i.total}. Mové la línea de tiempo para ver el cambio.`;
  } else {
    subtitulo.textContent = `Situación del ${fechaLarga(fecha)}. No describe el presente.`;
  }
}

export const ICONO = {
  alerta: '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M5.500 1h7L17 5.500v7L12.500 17h-7L1 12.500v-7z" fill="var(--bad)"/><path d="M9 4.500V10M9 12.600v.6" stroke="var(--bg)" stroke-width="2"/></svg>',
  aviso: '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 1l8.500 15.500H.5z" fill="var(--warn)"/><path d="M9 6.500v5M9 13.500v1" stroke="var(--bg)" stroke-width="2"/></svg>',
  personas: '<svg width="18" height="18" viewBox="0 0 18 18" fill="var(--bad)" aria-hidden="true"><circle cx="9" cy="5" r="3.500"/><path d="M2 17c0-4 3-7 7-7s7 3 7 7z"/></svg>',
  agua: '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 1c4 5 5.500 7 5.500 10a5.500 5.500 0 0 1-11 0C3.500 8 5 6 9 1z" fill="var(--hi)"/></svg>',
  dato: '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7" fill="none" stroke="var(--mut)" stroke-width="2"/></svg>',
};

type Item = { icono: keyof typeof ICONO; titulo: string; detalle: string };

const diaDe = (iso: string) => fechaLarga(
  new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Montevideo" }));

function puertos(estado: Estado): Item[] {
  const aptos = (estado.ina?.estaciones ?? []).filter((e) => e.qc_nivel?.estado === "ok");
  const evacuacion = aptos.filter((e) => e.evacuacion != null && e.nivel >= e.evacuacion);
  const alerta = aptos.filter((e) =>
    e.alerta != null && e.nivel >= e.alerta && !evacuacion.includes(e));
  const item = (lista: EstacionINA[], nivel: string, icono: Item["icono"]): Item[] =>
    lista.length ? [{
      icono,
      titulo: enumerar(lista.map((e) => e.nombre)),
      detalle: `Sobre el nivel de ${nivel} en Argentina, observado el ${diaDe(lista[0].nivel_fecha)}`,
    }] : [];
  return [...item(evacuacion, "evacuación", "alerta"), ...item(alerta, "alerta", "aviso")];
}

/** Lo más relevante del estado vigente, de lo más grave a lo contextual. */
export function pintarQueMirar(estado: Estado, informes: InformeSinae[]): void {
  const informe = informeVigente(informes);
  const items: Item[] = informe ? [{ icono: "personas", ...resumirInforme(informe) }] : [];
  items.push(...localidadesActivas().map((a): Item => ({
    icono: "alerta",
    titulo: `${a.estacion}: nivel sobre una mancha de inundación`,
    detalle: `Estimado con un nivel de ${num(a.nivel, 2)} m. No es un aviso oficial`,
  })));
  items.push(...puertos(estado));

  const lluvia = avisosDeLluvia();
  if (lluvia.length) {
    items.push({
      icono: "agua",
      titulo: `Lluvia abundante en ${enumerar(lluvia.map((a) => a.lugar.split(" — ")[0]))}`,
      detalle: `${lluvia[0].detalle}. La lluvia sola no implica inundación`,
    });
  }
  const mercedes = estado.ute_rio_negro?.maximos.find((m) => /Mercedes/.test(m.lugar));
  if (mercedes) {
    items.push({
      icono: "agua",
      titulo: `Mercedes: máximo previsto de ${num(mercedes.nivel, 2)}\u00a0m`,
      detalle: `Pronóstico de UTE para el ${mercedes.fecha.slice(0, 5)}, sin margen de error publicado`,
    });
  }
  const salto = estado.salto_grande;
  const saltoVigente = estado.estaciones.some((e) => e.id === -1 && e.qc_caudal?.estado === "ok");
  if (salto?.vertido != null && salto.total > 0 && saltoVigente) {
    items.push({
      icono: "agua",
      titulo: `Salto Grande suelta ${num(salto.total, 0)} m³/s`,
      detalle: `El ${num((salto.vertido / salto.total) * 100, 0)} % sale por el vertedero`,
    });
  }
  const nivel = estado.control_calidad?.resumen.nivel;
  const caidas = fuentesConProblemas(estado).length;
  if (nivel) {
    items.push({
      icono: "dato",
      titulo: `${nivel.ok ?? 0} estaciones con nivel vigente`,
      detalle: `Otras ${nivel.vencido ?? 0} tienen datos antiguos` +
        (caidas ? `, y ${caidas === 1 ? "una fuente no tiene" : `${caidas} fuentes no tienen`} datos recientes` : ""),
    });
  }
  document.getElementById("mirar")!.innerHTML = items.map((i) =>
    `<li>${ICONO[i.icono]}<b>${escapar(i.titulo)}</b><p class="mut peq">${escapar(i.detalle)}</p></li>`,
  ).join("");
  document.getElementById("hoy")!.hidden = false;
}
