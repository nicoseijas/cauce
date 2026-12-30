import {
  calendario, contarCursos, fechaBreve, fechaLarga, type ResumenDiario,
} from "./resumen-diario";

const PLAY = '<svg width="20" height="20" aria-hidden="true"><path d="M5 2l13 8-13 8z" fill="var(--blanco)"/></svg>';
const PAUSA = '<svg width="20" height="20" aria-hidden="true"><path d="M4 2h4v16H4zM12 2h4v16h-4z" fill="var(--blanco)"/></svg>';
const PASO_MS = 260;
const ALTO = 88;
const ALTO_EJE = 20;

export function setupLineaTiempo(opts: {
  resumen: ResumenDiario;
  /** rótulo del último día: «ahora» solo si el estado está vigente */
  rotuloFinal: string;
  alCambiar: (fecha: string, esUltimo: boolean) => void;
}): { irAlFinal: () => void } {
  const { resumen, rotuloFinal, alCambiar } = opts;
  const fechas = calendario(resumen);
  const ultimo = fechas.length - 1;
  const conteos = fechas.map((f) => {
    const dia = resumen.dias[f];
    return dia ? contarCursos(dia.cursos) : null;
  });
  // Una sola escala para ambos lados: las dos series cuentan ríos.
  const maxEncima = Math.max(...conteos.map((c) => c?.encima ?? 0));
  const maxDebajo = Math.max(...conteos.map((c) => c?.debajo ?? 0));

  const svg = document.getElementById("barras")!;
  const rango = document.getElementById("dia") as HTMLInputElement;
  const boton = document.getElementById("reproducir") as HTMLButtonElement;
  const tooltip = document.getElementById("tooltip")!;
  let actual = ultimo;
  let reloj = 0;

  function dibujar(): void {
    const ancho = svg.clientWidth;
    if (!ancho) return;
    const paso = ancho / fechas.length;
    // Con el pulgar del ancho de un día, el valor del range cae sobre su barra.
    rango.style.setProperty("--paso", `${paso}px`);
    const util = ALTO - ALTO_EJE - 4;
    const unidad = util / Math.max(1, maxEncima + maxDebajo);
    const eje = 2 + maxEncima * unidad;
    const barra = Math.max(1, Math.min(paso - 2, 14));
    let html = "";
    fechas.forEach((_, i) => {
      const x = i * paso;
      const c = conteos[i];
      if (i === actual) {
        html += `<rect x="${x}" y="0" width="${paso}" height="${ALTO - ALTO_EJE}" fill="var(--blue)" opacity="0.4"/>`;
      }
      if (!c) {
        html += `<rect x="${x}" y="${eje - 1}" width="${paso}" height="2" fill="var(--line)"/>`;
        return;
      }
      const x0 = x + (paso - barra) / 2;
      const arriba = c.encima * unidad;
      html +=
        `<rect x="${x0}" y="${eje - 1 - arriba}" width="${barra}" height="${arriba}" fill="var(--hi)"/>` +
        `<rect x="${x0}" y="${eje + 1}" width="${barra}" height="${c.debajo * unidad}" fill="var(--lo)"/>`;
    });
    const cada = ancho < 480 ? 15 : 7;
    for (let i = 0; i < fechas.length; i += cada) {
      if ((ultimo - i) * paso > 75) {
        html += `<text x="${i * paso}" y="${ALTO - 4}">${fechaBreve(fechas[i])}</text>`;
      }
    }
    html += `<text x="${ancho}" y="${ALTO - 4}" text-anchor="end" style="fill:var(--ink)">${rotuloFinal}</text>`;
    svg.innerHTML = html;
  }

  function descripcion(i: number): string {
    const c = conteos[i];
    return c
      ? `${c.encima} por encima y ${c.debajo} por debajo, de ${c.total} ríos medidos`
      : "Cauce no registró datos este día";
  }

  function ir(i: number): void {
    actual = i;
    rango.value = String(i);
    rango.setAttribute("aria-valuetext", `${fechaLarga(fechas[i])}: ${descripcion(i)}`);
    dibujar();
    alCambiar(fechas[i], i === ultimo);
  }

  function parar(): void {
    clearInterval(reloj);
    reloj = 0;
    boton.innerHTML = PLAY;
    boton.setAttribute("aria-label", `Reproducir los últimos ${fechas.length} días`);
  }

  boton.addEventListener("click", () => {
    if (reloj) {
      parar();
      return;
    }
    ir(actual === ultimo ? 0 : actual + 1);
    reloj = window.setInterval(() => {
      ir(actual + 1);
      if (actual === ultimo) parar();
    }, PASO_MS);
    boton.innerHTML = PAUSA;
    boton.setAttribute("aria-label", "Pausar");
  });
  rango.max = String(ultimo);
  rango.addEventListener("input", () => {
    parar();
    ir(Number(rango.value));
  });
  rango.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse") return;
    const caja = rango.getBoundingClientRect();
    const i = Math.max(0, Math.min(ultimo,
      Math.floor(((ev.clientX - caja.left) / caja.width) * fechas.length)));
    tooltip.innerHTML = `<strong>${fechaLarga(fechas[i])}</strong><br>${descripcion(i)}`;
    tooltip.style.display = "block";
    tooltip.style.left = `${Math.min(ev.clientX + 14, innerWidth - tooltip.offsetWidth - 8)}px`;
    tooltip.style.top = `${caja.top - tooltip.offsetHeight - 8}px`;
  });
  rango.addEventListener("pointerleave", () => { tooltip.style.display = "none"; });

  parar();
  document.getElementById("tiempo")!.classList.remove("cargando");
  new ResizeObserver(dibujar).observe(svg);
  ir(ultimo);

  return {
    irAlFinal: () => {
      parar();
      if (actual !== ultimo) ir(ultimo);
    },
  };
}
