/** Colores de estilo.css para MapLibre, que no resuelve variables CSS. */
const raiz = getComputedStyle(document.documentElement);

const color = (variable: string): string => raiz.getPropertyValue(variable).trim();

export const PALETA = {
  fondo: color("--map"),
  tierra: color("--land"),
  vecinos: color("--vecinos"),
  costa: color("--costa"),
  rio: color("--rio"),
  rioAlto: color("--rio-alto"),
  texto: color("--mapa-txt"),
  blanco: color("--blanco"),
  encima: color("--hi"),
  cerca: color("--cerca"),
  debajo: color("--lo"),
  aviso: color("--warn"),
  alerta: color("--bad"),
  tr10: color("--tr10"),
  tr100: color("--tr100"),
  trExtrema: color("--tr-extrema"),
  registrada: color("--registrada"),
  drenaje: color("--drenaje"),
};
