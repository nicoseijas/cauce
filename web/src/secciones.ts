/** Secciones bajo el mapa que describen el presente: puertos, lluvia, costa,
 * previsión y calidad. Solo se montan con un estado vigente. */

import { filasEstaciones, type Estado, type FilaEstacion, type Series } from "./estado";
import { montarGraficoAdaptable, type Punto } from "./grafico";
import { enumerar, escapar, ICONO, num } from "./resumen";

const ZONA = "America/Montevideo";

export const diaMes = (epoch: number) => new Date(epoch * 1000).toLocaleDateString("es-UY", {
  day: "numeric", month: "short", timeZone: ZONA,
}).replace(".", "");

export const diaMesHora = (epoch: number) => `${diaMes(epoch)}, ${
  new Date(epoch * 1000).toLocaleTimeString("es-UY", {
    hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA,
  })}`;

const epochDe = (iso: string) => Date.parse(iso) / 1000;

const porId = (id: string) => document.getElementById(id)!;

function mostrarSeccion(id: string): void {
  porId(id).hidden = false;
  document.querySelector<HTMLElement>(`#navegacion a[href="#${id}"]`)!.hidden = false;
}

function agregarBloque(destino: HTMLElement, titulo: string, valor: string, detalle: string): HTMLElement {
  const bloque = document.createElement("div");
  bloque.innerHTML =
    `<div class="cab-grafico"><h3>${escapar(titulo)}</h3><b>${escapar(valor)}</b></div>` +
    `<p class="est-grafico">${detalle}</p><div class="lienzo"></div>`;
  destino.append(bloque);
  return bloque.querySelector<HTMLElement>(".lienzo")!;
}

const serieNivel = (series: Series | null, f: FilaEstacion) =>
  (series?.estaciones[f.id]?.nivel ?? []) as Punto[];

type Puerto = FilaEstacion & { nivel: number; nivel_fecha: string; alerta: number; evacuacion: number };

function pintarPuertos(filas: FilaEstacion[], series: Series | null): void {
  const puertos = filas.filter((f): f is Puerto =>
    f.estacion_id.startsWith("ina-") && f.curso === "Río Uruguay" && f.qc_nivel?.estado === "ok" &&
    f.nivel != null && f.nivel_fecha != null && f.alerta != null && f.evacuacion != null)
    .sort((a, b) => b.lat - a.lat);
  if (!puertos.length) return;

  const evacuacion = puertos.filter((p) => p.nivel >= p.evacuacion);
  const alerta = puertos.filter((p) => p.nivel >= p.alerta && p.nivel < p.evacuacion);
  const nombres = (lista: Puerto[]) => enumerar(lista.map((p) => p.nombre));
  porId("puertos-titulo").textContent = evacuacion.length
    ? `${nombres(evacuacion)} ${evacuacion.length > 1 ? "superan" : "supera"} el nivel de evacuación en la costa argentina`
    : alerta.length
      ? `${nombres(alerta)}: nivel de alerta superado en la costa argentina`
      : "Ningún puerto argentino medido supera su nivel de alerta";

  mostrarSeccion("puertos");
  for (const p of puertos) {
    const [icono, distancia] = p.nivel >= p.evacuacion
      ? [ICONO.alerta, `${num(p.nivel - p.evacuacion, 2)} m sobre evacuación`]
      : p.nivel >= p.alerta
        ? [ICONO.aviso, `${num(p.nivel - p.alerta, 2)} m sobre alerta`]
        : [ICONO.dato, `${num(p.alerta - p.nivel, 2)} m por debajo de alerta`];
    const lienzo = agregarBloque(porId("puertos-graficos"), p.nombre, `${num(p.nivel, 2)} m`,
      `${icono}${distancia}, observado el ${diaMes(epochDe(p.nivel_fecha))}`);
    montarGraficoAdaptable(lienzo, {
      puntos: serieNivel(series, p), unidad: "m",
      marcas: [
        { valor: p.alerta, rotulo: `alerta ${num(p.alerta, 2)}`, clase: "aviso" },
        { valor: p.evacuacion, rotulo: `evacuación ${num(p.evacuacion, 2)}`, clase: "alerta" },
      ],
    });
  }
}

const HORAS_LLUVIA_ANA = 24;

function pintarLluvia(estado: Estado): boolean {
  const lluvia = [
    ...(estado.lluvia?.estaciones ?? []).map((e) => ({
      nombre: e.nombre, mm: e.mm24, fuente: e.fuente ?? "INUMET",
    })),
    ...(estado.ana?.estaciones ?? [])
      .filter((e) => e.mm24 != null && e.horas <= HORAS_LLUVIA_ANA)
      .map((e) => ({ nombre: e.nombre.split(" — ")[0], mm: e.mm24, fuente: "ANA, Brasil" })),
  ].sort((a, b) => b.mm - a.mm);
  if (!lluvia.length) {
    porId("lluvia-titulo").textContent = "Sin mediciones recientes de lluvia";
    return false;
  }
  const maximo = lluvia[0].mm;
  porId("lluvia-titulo").textContent = maximo > 0
    ? `${lluvia[0].nombre} recibió ${num(maximo, 0)}\u00a0mm en 24 horas`
    : "Las estaciones no registraron lluvia en 24 horas";
  const hasta = estado.lluvia?.hasta;
  porId("lluvia-intro").textContent =
    `Acumulado observado de 24 h${hasta ? `; INUMET, hasta el ${diaMesHora(epochDe(hasta))}` : ""}. ` +
    "INIA acumula de 09 a 09 h. La lluvia sola no indica inundación: antes tiene que llegar al río y subir su nivel.";
  porId("lluvia-barras").innerHTML = lluvia.map((e) =>
    `<li><span>${escapar(e.nombre)}<small>${escapar(e.fuente)}</small></span>` +
    `<span class="barra"><i style="width:${maximo ? (e.mm / maximo) * 78 : 0}%"></i>${num(e.mm, 1)} mm</span></li>`,
  ).join("");
  return true;
}

function pintarCosta(filas: FilaEstacion[], series: Series | null): boolean {
  const costa = filas.filter((f) =>
    f.estacion_id.startsWith("sohma-") && f.qc_nivel?.estado === "ok" && f.nivel != null && f.nivel_fecha);
  for (const f of costa) {
    const lienzo = agregarBloque(porId("costa-graficos"), f.nombre.split(" — ")[0], `${num(f.nivel!, 2)} m`,
      `Observado por SOHMA el ${diaMesHora(epochDe(f.nivel_fecha!))}`);
    montarGraficoAdaptable(lienzo, { puntos: serieNivel(series, f), unidad: "m" });
  }
  porId("costa").hidden = !costa.length;
  return costa.length > 0;
}

const PREVISIONES = [
  { clave: "mercedes_local", nombre: "Mercedes", unidad: "m", detalle: "nivel, cero local" },
  { clave: "paso_toros_oficial", nombre: "Paso de los Toros", unidad: "m", detalle: "nivel, cero oficial" },
  { clave: "erogado_palmar", nombre: "Represa de Palmar", unidad: "m³/s", detalle: "caudal erogado" },
] as const;

/** Diferencia mínima para describir una bajada; menos que esto es una meseta. */
const BAJADA_M = 0.1;

function pintarPrevision(estado: Estado): void {
  const ute = estado.ute_rio_negro;
  if (!ute || estado.fuentes.ute_rio_negro !== "ok") return;
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: ZONA });
  const dias = ute.dias.filter((d) => d.fecha >= hoy);
  const previsiones = PREVISIONES.map((p) => {
    const puntos = dias.flatMap((d): Punto[] => {
      const v = d[p.clave];
      return v == null ? [] : [[epochDe(`${d.fecha}T12:00:00-03:00`), v]];
    });
    return { ...p, puntos };
  }).filter((p) => p.puntos.length > 1);
  if (!previsiones.length) return;

  const maximoDe = (puntos: Punto[]) => puntos.reduce((a, b) => (b[1] > a[1] ? b : a));
  const mercedes = previsiones.find((p) => p.clave === "mercedes_local")?.puntos;
  if (mercedes) {
    const [cuando, maximo] = maximoDe(mercedes);
    porId("prevision-titulo").textContent = mercedes[mercedes.length - 1][1] < maximo - BAJADA_M
      ? `Mercedes: UTE prevé que el río Negro baje después del ${diaMes(cuando)}`
      : `Mercedes: UTE prevé el máximo para el ${diaMes(cuando)}`;
  }
  if (ute.actualizado) {
    porId("prevision-emision").textContent = `Emitida el ${diaMesHora(epochDe(ute.actualizado))}.`;
  }
  mostrarSeccion("prevision");
  for (const p of previsiones) {
    const [cuando, maximo] = maximoDe(p.puntos);
    const lienzo = agregarBloque(porId("prevision-graficos"), p.nombre,
      `${num(maximo, p.unidad === "m" ? 2 : 0)} ${p.unidad}`,
      `Máximo previsto, ${diaMes(cuando)} (${p.detalle})`);
    montarGraficoAdaptable(lienzo, { puntos: p.puntos, unidad: p.unidad, pronostico: true });
  }
}

const NOMBRE_FUENTE: Record<string, string> = {
  dinagua_wfs: "DINAGUA, niveles y caudales",
  salto_grande: "Salto Grande, represa",
  inumet_lluvia: "INUMET, lluvia horaria",
  inia_lluvia: "INIA, lluvia diaria",
  ina: "INA y Prefectura, Argentina",
  ute_rio_negro: "UTE, río Negro",
  ana: "ANA, Brasil",
  sohma: "SOHMA, costa",
  defesa_civil_rs: "Defesa Civil RS, Brasil",
  caru: "CARU, río Uruguay",
};

const ESTADO_FUENTE = {
  ok: "al día",
  caida: "sin datos recientes",
  vencida: "datos antiguos",
  sin_fecha: "sin fecha verificable",
  no_implementada: "no integrada",
};

const PARTES_QC = [
  { estados: ["ok"], rotulo: "Vigente", color: "var(--hi)" },
  { estados: ["vencido"], rotulo: "Antiguo", color: "var(--viejo)" },
  { estados: ["dudoso", "rechazado"], rotulo: "En revisión o excluido", color: "var(--warn)" },
  { estados: ["sin_dato"], rotulo: "Sin dato", color: "var(--nulo)" },
] as const;

function pintarCalidad(estado: Estado): void {
  const resumen = estado.control_calidad?.resumen;
  if (!resumen) return;
  const pintar = (id: string, conteo: typeof resumen.nivel): number => {
    const partes = PARTES_QC
      .map((p) => ({ ...p, n: p.estados.reduce((suma, e) => suma + (conteo[e] ?? 0), 0) }))
      .filter((p) => p.n > 0);
    const total = partes.reduce((suma, p) => suma + p.n, 0);
    porId(id).innerHTML =
      `<div class="proporcion" aria-hidden="true">${partes.map((p) =>
        `<i style="flex:${p.n};background:${p.color}"></i>`).join("")}</div>` +
      `<ul class="claves-qc">${partes.map((p) =>
        `<li style="--k:${p.color}">${p.rotulo}: ${p.n} (${num((p.n / total) * 100, 0)} %)</li>`).join("")}</ul>`;
    return total;
  };
  const total = pintar("calidad-nivel", resumen.nivel);
  pintar("calidad-caudal", resumen.caudal);
  porId("calidad-titulo").textContent =
    `${resumen.nivel.ok ?? 0} de ${total} estaciones tienen un nivel vigente`;

  const cobertura = estado.activacion_cobertura;
  porId("calidad-avisos").textContent = cobertura
    ? `De ${cobertura.configuradas} localidades candidatas, ${cobertura.habilitadas} están validadas. ` +
      "Falta comprobar, con crecientes completas, cómo se relaciona el nivel de cada estación con las " +
      "manchas de su localidad. Por eso Cauce no emite avisos de inundación."
    : "";

  porId("calidad-fuentes").innerHTML = Object.entries(estado.fuentes_detalle ?? {}).map(([clave, f]) => {
    const ultima = f.ultima_observacion;
    // INIA publica solo la fecha: sin hora local, Date.parse la correría un día.
    const hasta = !ultima ? "" : ultima.length > 10
      ? `hasta el ${diaMesHora(epochDe(ultima))}`
      : `hasta el ${diaMes(epochDe(`${ultima}T12:00:00-03:00`))}`;
    const icono = f.estado === "ok" || f.estado === "no_implementada" ? "" : ICONO.aviso;
    return `<div><dt>${escapar(NOMBRE_FUENTE[clave] ?? clave)}</dt>` +
      `<dd>${icono}${ESTADO_FUENTE[f.estado]}<small>${hasta}</small></dd></div>`;
  }).join("");
  mostrarSeccion("calidad");
}

export function pintarSecciones(estado: Estado, series: Series | null): void {
  const filas = filasEstaciones(estado);
  pintarPuertos(filas, series);
  const hayLluvia = pintarLluvia(estado);
  const hayCosta = pintarCosta(filas, series);
  if (hayLluvia || hayCosta) mostrarSeccion("lluvia");
  pintarPrevision(estado);
  pintarCalidad(estado);
}
