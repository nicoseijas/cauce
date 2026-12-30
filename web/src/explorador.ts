/** Explorador de estaciones: hidrograma, estadísticas y tabla ordenable. */

import { textoFactor } from "./resumen-diario";
import type { FilaEstacion, ResultadoQC, Series } from "./estado";
import { cambioDiario, resumirSerie } from "./estadisticas";
import { montarGraficoAdaptable, type Marca, type Punto } from "./grafico";
import { posicionEstacional, textoPercentil, type Percentiles, type PosicionEstacional } from "./percentiles";
import { escapar, num } from "./resumen";
import { diaMes, diaMesHora } from "./secciones";

type Variable = "nivel" | "caudal";

const VIGENCIA_H = 48;
const FILAS_VISIBLES = 12;

const ROTULO_QC: Record<ResultadoQC["estado"], string> = {
  ok: "aprobado",
  vencido: "dato antiguo",
  dudoso: "en revisión",
  rechazado: "excluido",
  sin_dato: "sin dato",
};

type Fila = {
  estacion: FilaEstacion;
  nivel: number | null;
  cambio: number | null;
  caudal: number | null;
  factor: number | null;
  estacional: PosicionEstacional | null;
  horas: number;
};

const conSigno = (v: number, texto: string) => (v > 0 ? "+" : v < 0 ? "−" : "") + texto;
const decimalesCaudal = (v: number) => (Math.abs(v) < 10 ? 2 : Math.abs(v) < 100 ? 1 : 0);
const textoCaudal = (v: number) => num(v, decimalesCaudal(v));

function horasDesde(iso: string | null, ahoraMs: number): number {
  return iso ? (ahoraMs - Date.parse(iso)) / 3_600_000 : Infinity;
}

/** La antigüedad se mide contra el reloj del lector: con un estado sin
 * actualizar, `nivel_horas` seguiría describiendo como reciente un dato viejo. */
function filaVigente(
  f: FilaEstacion, series: Series, percentiles: Percentiles | null, ahoraMs: number,
): Fila | null {
  const hNivel = f.qc_nivel?.estado === "ok" ? horasDesde(f.nivel_fecha, ahoraMs) : Infinity;
  const hCaudal = f.qc_caudal?.estado === "ok" ? horasDesde(f.caudal_fecha, ahoraMs) : Infinity;
  const horas = Math.min(hNivel, hCaudal);
  if (horas > VIGENCIA_H) return null;
  const serie = series.estaciones[f.id]?.nivel as Punto[] | undefined;
  const nivelVigente = hNivel <= VIGENCIA_H;
  const caudalVigente = hCaudal <= VIGENCIA_H;
  return {
    estacion: f,
    nivel: nivelVigente ? f.nivel : null,
    cambio: nivelVigente && serie?.length ? cambioDiario(serie)?.porDia ?? null : null,
    caudal: caudalVigente ? f.caudal : null,
    factor: caudalVigente ? f.factor : null,
    estacional: caudalVigente ? posicionEstacional(percentiles, f.id, f.caudal_fecha, f.caudal) : null,
    horas,
  };
}

const nombreConCurso = (f: FilaEstacion) =>
  !f.curso || f.nombre.toLowerCase().includes(f.curso.toLowerCase()) ? f.nombre : `${f.nombre}, ${f.curso}`;

export function montarExplorador(opts: {
  filas: FilaEstacion[];
  series: Series;
  /** área de la cuenca de aporte, por id de estación */
  areas: Map<string, number>;
  percentiles: Percentiles | null;
  alAbrirFicha: (slug: string) => void;
}): void {
  const { series, areas, percentiles } = opts;
  const estaciones = opts.filas
    .filter((f) => {
      const s = series.estaciones[f.id];
      return (s?.nivel?.length || s?.caudal?.length) && f.curso && !/acu[ií]fero/i.test(f.curso);
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  if (!estaciones.length) return;

  const ahoraMs = Date.now();
  const vigentes = estaciones.flatMap((f) => filaVigente(f, series, percentiles, ahoraMs) ?? []);
  const seccion = document.getElementById("estaciones")!;
  seccion.hidden = false;
  document.querySelector<HTMLElement>('#navegacion a[href="#estaciones"]')!.hidden = false;

  const selector = seccion.querySelector<HTMLSelectElement>("#explorar-estacion")!;
  const botones = [...seccion.querySelectorAll<HTMLButtonElement>("[data-variable]")];
  const lienzo = seccion.querySelector<HTMLElement>("#explorar-grafico")!;
  const porId = new Map(estaciones.map((f) => [f.id, f]));
  const conLectura = new Set(vigentes.map((v) => v.estacion.id));
  const grupo = (rotulo: string, lista: FilaEstacion[]) => lista.length
    ? `<optgroup label="${rotulo}">${lista.map((f) =>
        `<option value="${escapar(f.id)}">${escapar(nombreConCurso(f))}</option>`).join("")}</optgroup>`
    : "";
  selector.innerHTML =
    grupo("Con lectura de las últimas 48 h", estaciones.filter((f) => conLectura.has(f.id))) +
    grupo("Sin lectura reciente", estaciones.filter((f) => !conLectura.has(f.id)));

  const comparables = vigentes.flatMap((v) => v.estacional ?? []);
  const muyAltas = comparables.filter((p) => p.desde >= 95).length;
  if (comparables.length) {
    seccion.querySelector("#estaciones-epoca")!.textContent =
      `${muyAltas} de las ${comparables.length} estaciones comparables tienen un caudal más alto que el 95 % ` +
      "de los registrados en esta época del año.";
  }

  let elegida = estaciones[0];
  let variable: Variable = "nivel";

  function pintarEstacion(): void {
    const serie = series.estaciones[elegida.id];
    if (!serie[variable]?.length) variable = variable === "nivel" ? "caudal" : "nivel";
    const puntos = serie[variable] as Punto[];
    const esNivel = variable === "nivel";
    const unidad = esNivel ? "m" : "m³/s";
    const texto = (v: number) => `${esNivel ? num(v, 2) : textoCaudal(v)} ${unidad}`;
    selector.value = elegida.id;
    for (const b of botones) {
      b.disabled = !serie[b.dataset.variable as Variable]?.length;
      b.setAttribute("aria-pressed", String(b.dataset.variable === variable));
    }

    const marcas: Marca[] = [];
    if (esNivel && elegida.alerta != null) {
      marcas.push({ valor: elegida.alerta, rotulo: `alerta ${num(elegida.alerta, 2)}`, clase: "aviso" });
    }
    if (esNivel && elegida.evacuacion != null) {
      marcas.push({ valor: elegida.evacuacion, rotulo: `evacuación ${num(elegida.evacuacion, 2)}`, clase: "alerta" });
    }
    if (!esNivel && elegida.q_medio) {
      marcas.push({ valor: elegida.q_medio, rotulo: `media ${textoCaudal(elegida.q_medio)}`, clase: "referencia" });
    }
    montarGraficoAdaptable(lienzo, { puntos, unidad, marcas, alto: 320 });

    const s = resumirSerie(puntos);
    const datos: [string, string][] = [
      ["Última lectura", texto(s.ultimo[1])],
      ["Fecha", diaMesHora(s.ultimo[0])],
      ["Máximo", `${texto(s.maximo[1])}, ${diaMes(s.maximo[0])}`],
      ["Mínimo", `${texto(s.minimo[1])}, ${diaMes(s.minimo[0])}`],
      ["Mediana de lecturas", texto(s.mediana)],
    ];
    if (s.cambio) {
      datos.push([`Cambio medio en ${num(s.cambio.dias, 1)} días`,
        `${conSigno(s.cambio.porDia, texto(Math.abs(s.cambio.porDia)))}/día`]);
    }
    if (!esNivel && elegida.factor != null) {
      datos.push(["Frente al caudal medio", textoFactor(elegida.factor)]);
    }
    const estacional = esNivel ? null
      : vigentes.find((v) => v.estacion.id === elegida.id)?.estacional;
    if (estacional) {
      datos.push(["Para esta época", estacional.frase],
        ["Años comparados", `${estacional.anios}, entre ${estacional.periodo.join(" y ")}`]);
    }
    const area = areas.get(elegida.id);
    if (area) {
      datos.push(["Área de cuenca", `${num(area, 0)} km²`]);
      if (!esNivel) datos.push(["Caudal específico", `${num((s.ultimo[1] / area) * 1000, 1)} L/s/km²`]);
    }
    const qc = esNivel ? elegida.qc_nivel : elegida.qc_caudal;
    datos.push(
      ["Lecturas", String(puntos.length)],
      ["Hueco más largo", `${num(s.huecoMaximoDias, 1)} días`],
      ["Control de calidad", qc ? ROTULO_QC[qc.estado] : "sin evaluar"],
    );
    seccion.querySelector("#explorar-datos")!.innerHTML = datos.map(([rotulo, valor]) =>
      `<div><dt>${rotulo}</dt><dd>${escapar(valor)}</dd></div>`).join("");
    seccion.querySelector("#explorar-pie")!.textContent =
      `${nombreConCurso(elegida)}. Fuente: ${elegida.fuente}. ` +
      `${elegida.clasificacion === "pronosticado" ? "Serie prevista, no observada." : "Dato observado."} ` +
      (esNivel && elegida.referencia_vertical ? `Nivel con referencia ${elegida.referencia_vertical}. ` : "") +
      "Las franjas marcan períodos sin lecturas.";
  }

  function elegir(id: string): void {
    elegida = porId.get(id)!;
    pintarEstacion();
  }

  selector.addEventListener("change", () => elegir(selector.value));
  for (const b of botones) {
    b.addEventListener("click", () => {
      variable = b.dataset.variable as Variable;
      pintarEstacion();
    });
  }
  seccion.querySelector("#explorar-ficha")!.addEventListener("click", () => opts.alAbrirFicha(elegida.slug));

  montarTabla(seccion, vigentes, (id) => {
    elegir(id);
    seccion.scrollIntoView();
    selector.focus({ preventScroll: true });
  });

  const conCambio = vigentes.filter((v) => v.cambio != null)
    .sort((a, b) => Math.abs(b.cambio!) - Math.abs(a.cambio!));
  elegir((conCambio[0] ?? vigentes[0])?.estacion.id ?? estaciones[0].id);
}

const COLUMNAS: { rotulo: string; valor: (f: Fila) => string | number | null; texto: (f: Fila) => string }[] = [
  { rotulo: "Estación", valor: (f) => f.estacion.nombre, texto: (f) => f.estacion.nombre },
  { rotulo: "Río o laguna", valor: (f) => f.estacion.curso, texto: (f) => f.estacion.curso ?? "–" },
  { rotulo: "Nivel (m)", valor: (f) => f.nivel, texto: (f) => (f.nivel == null ? "–" : num(f.nivel, 2)) },
  {
    rotulo: "Cambio (m/día)",
    valor: (f) => f.cambio,
    texto: (f) => {
      if (f.cambio == null) return "–";
      const redondeado = Math.round(f.cambio * 100) / 100;
      return conSigno(redondeado, num(Math.abs(redondeado), 2));
    },
  },
  { rotulo: "Caudal (m³/s)", valor: (f) => f.caudal, texto: (f) => (f.caudal == null ? "–" : textoCaudal(f.caudal)) },
  { rotulo: "Frente a su media", valor: (f) => f.factor, texto: (f) => (f.factor == null ? "–" : textoFactor(f.factor)) },
  {
    rotulo: "Percentil para la época",
    valor: (f) => (f.estacional ? f.estacional.desde + f.estacional.hasta : null),
    texto: (f) => (f.estacional ? textoPercentil(f.estacional) : "–"),
  },
  { rotulo: "Antigüedad (h)", valor: (f) => f.horas, texto: (f) => num(f.horas, 0) },
];
const COLUMNA_CAMBIO = 3;

function montarTabla(seccion: HTMLElement, filas: Fila[], alElegir: (id: string) => void): void {
  const tabla = seccion.querySelector<HTMLTableElement>("#tabla-estaciones")!;
  const filtro = seccion.querySelector<HTMLInputElement>("#filtrar-estaciones")!;
  const verTodas = seccion.querySelector<HTMLButtonElement>("#ver-todas")!;
  const aviso = seccion.querySelector<HTMLElement>("#orden-estado")!;
  const cuerpo = tabla.tBodies[0];
  const cotejo = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

  const cabecera = tabla.tHead!.rows[0];
  cabecera.innerHTML = COLUMNAS.map((c, i) =>
    `<th scope="col"><button type="button" data-columna="${i}">${c.rotulo}` +
    `<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1l4 7H1z" fill="currentColor"/></svg>` +
    `</button></th>`).join("");

  const trs = new Map<Fila, HTMLTableRowElement>(filas.map((f) => {
    const tr = document.createElement("tr");
    tr.innerHTML = COLUMNAS.map((c, i) => i
      ? `<td>${escapar(c.texto(f))}</td>`
      : `<th scope="row"><button type="button" class="enlace" data-estacion="${escapar(f.estacion.id)}">${
          escapar(c.texto(f))}</button></th>`).join("");
    return [f, tr];
  }));

  let columna = COLUMNA_CAMBIO;
  let ascendente = false;
  let todas = false;

  function pintar(): void {
    const texto = filtro.value.trim();
    const coincide = (f: Fila) => {
      const donde = `${f.estacion.nombre} ${f.estacion.curso}`;
      return sinAcentos(donde).includes(sinAcentos(texto));
    };
    const { valor } = COLUMNAS[columna];
    const signo = ascendente ? 1 : -1;
    const orden = [...filas].sort((a, b) => {
      const x = valor(a);
      const y = valor(b);
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return signo * (typeof x === "number" ? x - (y as number) : cotejo.compare(x, y as string));
    });
    let visibles = 0;
    for (const f of orden) {
      const tr = trs.get(f)!;
      const pasa = coincide(f);
      tr.hidden = !pasa || (!todas && visibles >= FILAS_VISIBLES);
      if (pasa) visibles++;
      cuerpo.append(tr);
    }
    [...cabecera.cells].forEach((th, i) => {
      if (i === columna) th.setAttribute("aria-sort", ascendente ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    });
    seccion.querySelector("#tabla-estaciones-titulo")!.textContent =
      `${visibles} ${visibles === 1 ? "estación" : "estaciones"} con lectura de las últimas 48 h`;
    verTodas.hidden = visibles <= FILAS_VISIBLES;
    verTodas.textContent = todas ? "Mostrar menos" : `Ver las ${visibles} estaciones`;
  }

  cabecera.addEventListener("click", (ev) => {
    const boton = (ev.target as HTMLElement).closest<HTMLElement>("[data-columna]");
    if (!boton) return;
    const nueva = Number(boton.dataset.columna);
    ascendente = nueva === columna ? !ascendente : true;
    columna = nueva;
    pintar();
    aviso.textContent =
      `Ordenado por ${COLUMNAS[columna].rotulo}, ${ascendente ? "de menor a mayor" : "de mayor a menor"}`;
  });
  cuerpo.addEventListener("click", (ev) => {
    const boton = (ev.target as HTMLElement).closest<HTMLElement>("[data-estacion]");
    if (boton) alElegir(boton.dataset.estacion!);
  });
  filtro.addEventListener("input", pintar);
  verTodas.addEventListener("click", () => {
    todas = !todas;
    pintar();
  });
  pintar();
}

function sinAcentos(t: string): string {
  return t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
