"""Percentiles estacionales de caudal diario por estación de DINAGUA.

Responde si un caudal es alto o bajo *para la época del año*. Usa las series
diarias que DINAGUA publica en su consulta de series históricas (SIH), un
formulario JSF sin API: por eso se corre a mano y se versiona el resultado, en
lugar de depender del formulario en cada actualización.

    python pipeline/build_percentiles.py            # descarga lo que falte
    python pipeline/build_percentiles.py --renovar  # vuelve a descargar todo

Para cada tramo de 10 días del año se juntan los caudales medios diarios de
±15 días de todos los años completos disponibles. Los días sucesivos no son
independientes: la resolución real la da la cantidad de años, no la de días,
y por eso no se publican percentiles más extremos que 5 y 95.

Entrada cacheada: data/raw/sih/<ID Estación>.csv
Salida: web/public/data/percentiles_caudal.json
"""

from __future__ import annotations

import argparse
import csv
import html
import io
import json
import logging
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).parent))
import wfs

log = logging.getLogger(__name__)

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "data" / "raw" / "sih"
SALIDA = RAIZ / "web" / "public" / "data" / "percentiles_caudal.json"

SIH = "https://www.ambiente.gub.uy"
URL_SERIES = f"{SIH}/SIH/paginas/sdh/consultaHDMCApublic.xhtml"
FORM = "formConsultaHorario"
PROMEDIO, ESCALA_DIARIA = "2", "3"

DESDE = 1980
PASO_DIAS = 10
SEMIVENTANA_DIAS = 15
# La guía de caudales ambientales de DINAGUA pide series de al menos 20 años.
ANIOS_MINIMOS = 20
# Un año cuenta en una ventana de 31 días si aporta al menos dos tercios.
DIAS_MINIMOS_POR_ANIO = 21
PERCENTILES = tuple(range(5, 100, 5))
CALIDAD_EXCLUIDA = {"Dato dudoso", "Afectado por remanso"}


class SihError(RuntimeError):
    """El formulario de series no respondió con la estructura esperada."""


def _view_state(texto: str) -> str:
    hallados = re.findall(r'ViewState[^>]*?(?:value="|><!\[CDATA\[)([^"\]]+)', texto)
    if not hallados:
        raise SihError("respuesta sin ViewState")
    return html.unescape(hallados[-1])


def descargar_serie(id_estacion: int, hasta: date) -> str | None:
    """CSV de caudal medio diario, o None si la estación no publica caudal."""
    sesion = requests.Session()
    pagina = sesion.get(URL_SERIES, timeout=30)
    pagina.raise_for_status()
    pagina.encoding = "utf-8"
    accion = re.search(rf'<form id="{FORM}"[^>]*action="([^"]+)"', pagina.text)
    if not accion:
        raise SihError("no se encontró el formulario de series")
    destino = SIH + html.unescape(accion[1])
    estado = _view_state(pagina.text)
    campos = {
        FORM: FORM,
        f"{FORM}:tipoEstFiltro_input": "",
        f"{FORM}:estacion_input": str(id_estacion),
        f"{FORM}:fechaDesde_input": f"01/01/{DESDE} 00:00",
        f"{FORM}:fechaHasta_input": f"{hasta:%d/%m/%Y} 00:00",
        f"{FORM}:variables_input": "",
        f"{FORM}:fcal_input": "",
        f"{FORM}:ptiempo_input": "",
        f"{FORM}:datatableConsultaHorario_rppDD": "50",
    }

    def enviar(extra: dict[str, str]) -> str:
        nonlocal estado
        parcial = "javax.faces.partial.ajax" in extra
        r = sesion.post(
            destino,
            data={**campos, **extra, "javax.faces.ViewState": estado},
            headers={"Faces-Request": "partial/ajax"} if parcial else {},
            timeout=60,
        )
        r.raise_for_status()
        r.encoding = "utf-8-sig"
        if parcial:
            estado = _view_state(r.text)
        return r.text

    respuesta = enviar({
        "javax.faces.partial.ajax": "true",
        "javax.faces.source": f"{FORM}:estacion",
        "javax.faces.partial.execute": f"{FORM}:estacion",
        "javax.faces.partial.render": f"{FORM}:variables",
        "javax.faces.behavior.event": "valueChange",
        "javax.faces.partial.event": "change",
    })
    caudal = re.search(r'<option value="(\d+)"[^>]*>\s*Q - ', respuesta)
    if not caudal:
        return None
    campos.update({
        f"{FORM}:variables_input": caudal[1],
        f"{FORM}:fcal_input": PROMEDIO,
        f"{FORM}:ptiempo_input": ESCALA_DIARIA,
    })
    buscar = re.search(rf'<button id="({FORM}:[^"]+)"[^>]*>(?:(?!</button>).)*Buscar', pagina.text, re.S)
    if not buscar:
        raise SihError("no se encontró el botón Buscar")
    resultado = enviar({
        "javax.faces.partial.ajax": "true",
        "javax.faces.source": buscar[1],
        "javax.faces.partial.execute": "@all",
        "javax.faces.partial.render": f"{FORM}:pnlhorarioConsulta",
        buscar[1]: buscar[1],
    })
    if f"{FORM}:csv" not in resultado:
        return None
    texto = enviar({f"{FORM}:csv": f"{FORM}:csv"})
    if not texto.startswith('"Fecha","Valor","Unidad"'):
        raise SihError("la exportación no es el CSV esperado")
    return texto


def leer_serie(texto: str) -> list[tuple[date, float, str]]:
    filas = csv.DictReader(io.StringIO(texto))
    return [
        (datetime.strptime(f["Fecha"][:10], "%d/%m/%Y").date(), float(f["Valor"]),
         f["Índice de calidad"])
        for f in filas if f["Valor"]
    ]


def cuantil(ordenados: list[float], p: float) -> float:
    """Interpolación lineal entre estadísticos de orden (tipo 7)."""
    posicion = (len(ordenados) - 1) * p / 100
    base = int(posicion)
    siguiente = min(base + 1, len(ordenados) - 1)
    return ordenados[base] + (ordenados[siguiente] - ordenados[base]) * (posicion - base)


def dia_del_anio(d: date) -> int:
    """1 a 365; el 29 de febrero comparte posición con el 28."""
    return date(2001, d.month, min(d.day, 28) if d.month == 2 else d.day).timetuple().tm_yday


def resumir_estacion(
    serie: list[tuple[date, float, str]], ultimo_anio: int
) -> dict | None:
    """Percentiles por tramo del año, o None si ningún tramo alcanza los años mínimos."""
    apta = [
        (d, q, calidad) for d, q, calidad in serie
        if d.year <= ultimo_anio and calidad not in CALIDAD_EXCLUIDA and q >= 0
    ]
    tramos: list[dict | None] = []
    for centro in range(1, 366, PASO_DIAS):
        # Una ventana que cruza fin de año pertenece al año de su centro.
        por_anio: dict[int, list[float]] = defaultdict(list)
        for d, q, _ in apta:
            desfase = dia_del_anio(d) - centro
            if desfase > 182:
                anio, desfase = d.year + 1, desfase - 365
            elif desfase < -182:
                anio, desfase = d.year - 1, desfase + 365
            else:
                anio = d.year
            if abs(desfase) <= SEMIVENTANA_DIAS:
                por_anio[anio].append(q)
        completos = [v for v in por_anio.values() if len(v) >= DIAS_MINIMOS_POR_ANIO]
        if len(completos) < ANIOS_MINIMOS:
            tramos.append(None)
            continue
        valores = sorted(q for v in completos for q in v)
        tramos.append({
            "anios": len(completos),
            "min": float(f"{valores[0]:.4g}"),
            "max": float(f"{valores[-1]:.4g}"),
            "p": [float(f"{cuantil(valores, p):.4g}") for p in PERCENTILES],
        })
    if not any(tramos):
        return None
    calidades = Counter(calidad for *_, calidad in apta)
    return {
        "desde": apta[0][0].year,
        "hasta": apta[-1][0].year,
        "estimados_pct": round(100 * calidades["Dato estimado o calculado"] / len(apta), 1),
        "tramos": tramos,
    }


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--renovar", action="store_true", help="ignora las series cacheadas")
    args = parser.parse_args()

    hoy = date.today()
    ultimo_anio = hoy.year - 1
    CACHE.mkdir(parents=True, exist_ok=True)
    catalogo = [
        f["properties"] for f in wfs._get("dinagua:V_Catalogo_publica", timeout=60)
        if f["properties"].get("ultima_caudal_fecha")
    ]

    def procesar(p: dict) -> tuple[dict, dict | None]:
        archivo = CACHE / f"{p['ID Estación']}.csv"
        if args.renovar or not archivo.exists():
            texto = descargar_serie(p["ID Estación"], hoy)
            archivo.write_text(texto or "", encoding="utf-8")
        texto = archivo.read_text(encoding="utf-8")
        return p, resumir_estacion(leer_serie(texto), ultimo_anio) if texto else None

    # Dos conexiones: es un formulario interactivo, no un servicio de datos.
    with ThreadPoolExecutor(2) as grupo:
        resultados = list(grupo.map(procesar, catalogo))

    estaciones = {}
    for p, resumen in resultados:
        if resumen:
            estaciones[str(p["id"])] = resumen
        else:
            log.info("sin percentiles: %s (menos de %d años útiles)", p["Nombre"], ANIOS_MINIMOS)

    SALIDA.write_text(json.dumps({
        "generado": hoy.isoformat(),
        "clasificacion": "derivado",
        "variable": "caudal medio diario (m3/s)",
        "periodo": [DESDE, ultimo_anio],
        "paso_dias": PASO_DIAS,
        "semiventana_dias": SEMIVENTANA_DIAS,
        "anios_minimos": ANIOS_MINIMOS,
        "percentiles": PERCENTILES,
        "calidad_excluida": sorted(CALIDAD_EXCLUIDA),
        "estaciones": estaciones,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log.info("%d de %d estaciones con percentiles, %.0f KB",
             len(estaciones), len(catalogo), SALIDA.stat().st_size / 1024)


if __name__ == "__main__":
    main()
