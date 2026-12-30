import { fechaLarga } from "./resumen-diario";

type Departamento = {
  departamento: string;
  desplazadas: number;
  evacuadas: number | null;
  autoevacuadas: number | null;
};

export type InformeSinae = {
  fecha: string;
  url: string;
  desplazadas: number;
  evacuadas: number | null;
  autoevacuadas: number | null;
  rutas_cortadas: number | null;
  departamentos: Departamento[];
  inconsistencias: string[];
};

/** SINAE deja de informar cuando el evento termina: pasado este plazo, el
 * último informe es un antecedente y no describe el presente. */
const VIGENCIA_H = 48;

const RUTAS_URL =
  "https://www.gub.uy/sistema-nacional-emergencias/pagina-embebida/visualizador-rutas-nacionales-cortadas";

const entero = (n: number) => n.toLocaleString("es-UY", { useGrouping: true });

function escapar(t: string): string {
  return t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function cuando(informe: InformeSinae): string {
  return `${fechaLarga(informe.fecha.slice(0, 10))} a las ${informe.fecha.slice(11, 16)}`;
}

export async function cargarInformes(url: string): Promise<InformeSinae[]> {
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    return ((await res.json()) as { informes: InformeSinae[] }).informes;
  } catch {
    return [];
  }
}

export function informeVigente(informes: InformeSinae[], ahoraMs = Date.now()): InformeSinae | null {
  const ultimo = informes[informes.length - 1];
  return ultimo && ahoraMs - Date.parse(ultimo.fecha) <= VIGENCIA_H * 3_600_000 ? ultimo : null;
}

export function resumirInforme(i: InformeSinae): { titulo: string; detalle: string } {
  const desglose = i.evacuadas != null && i.autoevacuadas != null
    ? `: ${entero(i.evacuadas)} evacuadas y ${entero(i.autoevacuadas)} autoevacuadas`
    : "";
  return {
    titulo: `${entero(i.desplazadas)} ${i.desplazadas === 1 ? "persona desplazada" : "personas desplazadas"}`,
    detalle: `Informe oficial de SINAE del ${cuando(i)}${desglose}`,
  };
}

export function pintarAfectaciones(informes: InformeSinae[]): void {
  const vigente = informeVigente(informes);
  if (!vigente) return;
  const anterior = informes[informes.length - 2];
  const maximo = Math.max(...vigente.departamentos.map((d) => d.desplazadas), 1);
  const barras = vigente.departamentos.filter((d) => d.desplazadas > 0).map((d) =>
    `<li><span>${escapar(d.departamento)}</span>` +
    `<span class="barra"><i style="width:${(d.desplazadas / maximo) * 100}%"></i></span>` +
    `<b>${entero(d.desplazadas)}</b></li>`).join("");

  document.getElementById("afectaciones-detalle")!.innerHTML =
    (barras ? `<ul class="barras-depto">${barras}</ul>` : "") +
    (anterior
      ? `<div>El informe anterior, del ${cuando(anterior)}, registraba ${entero(anterior.desplazadas)}.</div>`
      : "") +
    (vigente.rutas_cortadas != null
      ? `<div>Rutas nacionales cortadas en ese informe: ${vigente.rutas_cortadas}. ` +
        `<a href="${RUTAS_URL}" target="_blank" rel="noopener">Ver el mapa de SINAE</a></div>`
      : "") +
    `<div>Cubre todos los eventos meteorológicos adversos, no solo inundaciones. ` +
    `<a href="${escapar(vigente.url)}" target="_blank" rel="noopener">Leer el informe</a></div>` +
    (vigente.inconsistencias.length
      ? `<div>Cifras omitidas porque no cierran en el original: ${escapar(vigente.inconsistencias.join("; "))}.</div>`
      : "");
  document.getElementById("afectaciones")!.hidden = false;
}
