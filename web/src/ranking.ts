import { categoriaAnomalia } from "./estado";
import { nombreCurso, textoFactor, type FactorDiario } from "./resumen-diario";

const PASOS_ENCIMA = [1.5, 2, 3, 5, 8];
const PASOS_DEBAJO = PASOS_ENCIMA.map((p) => 1 / p);

function escapar(t: string): string {
  return t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function medidor(factor: number): string {
  const categoria = categoriaAnomalia(factor);
  const llenos = categoria === "encima"
    ? PASOS_ENCIMA.filter((p) => factor >= p).length
    : categoria === "debajo"
      ? PASOS_DEBAJO.filter((p) => factor <= p).length
      : 0;
  const color = categoria === "encima" ? "var(--hi)" : "var(--lo)";
  return `<span class="medidor" aria-hidden="true">${PASOS_ENCIMA.map((_, i) =>
    `<i${i < llenos ? ` style="background:${color}"` : ""}></i>`).join("")}</span>`;
}

export function pintarRanking(
  cursos: Record<string, FactorDiario>,
  elegido: string | null,
): void {
  const lista = document.getElementById("ranking")!;
  const foco = (document.activeElement as HTMLElement | null)?.dataset.curso;
  const filas = Object.entries(cursos).sort(([, a], [, b]) => b.factor - a.factor);
  lista.innerHTML = filas.length
    ? filas.map(([curso, f]) =>
        `<li><button type="button" data-curso="${escapar(curso)}" aria-pressed="${curso === elegido}">` +
        `<span class="v">${textoFactor(f.factor)}</span>` +
        `<span><span class="n">${escapar(nombreCurso(curso))}</span>${medidor(f.factor)}` +
        (f.insumo_clasificacion === "pronosticado"
          ? `<span class="mut peq">con caudal pronosticado</span>` : "") +
        `</span></button></li>`).join("")
    : `<li class="mut">Sin mediciones para mostrar.</li>`;
  if (foco) lista.querySelector<HTMLElement>(`[data-curso="${CSS.escape(foco)}"]`)?.focus();
}
