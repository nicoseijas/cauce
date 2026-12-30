"""Reúne los informes de situación de SINAE en web/public/data/afectaciones.json.

SINAE publica cada informe como una página con tablas, sin API. Solo se
conservan las cifras que cierran con otra cifra del mismo informe; las que no
cierran quedan en null y se describen en `inconsistencias`. Si SINAE no
responde, el archivo anterior no se toca: cada informe lleva su propia fecha.
"""

from __future__ import annotations

import html
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import requests

from build_series import VENTANA_DIAS

log = logging.getLogger(__name__)

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "web" / "public" / "data" / "afectaciones.json"
LISTADO_URL = "https://www.gub.uy/sistema-nacional-emergencias/comunicacion/publicaciones"
ENLACE_INFORME = re.compile(r'href="([^"#?]*/informe-situacion-eventos-meteorologicos-adversos-[^"#?]+)"')
HORA_LOCAL = timezone(timedelta(hours=-3))


class InformeInvalido(ValueError):
    pass


def _texto(fragmento: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragmento))).strip()


def _entero(celda: str) -> int | None:
    return int(celda.replace(".", "")) if re.fullmatch(r"\d{1,3}(\.\d{3})*|\d+", celda) else None


def _tablas(pagina: str) -> list[list[list[str]]]:
    return [
        [
            [_texto(c) for c in re.findall(r"<t[hd]\b.*?</t[hd]>", fila, re.S)]
            for fila in re.findall(r"<tr\b.*?</tr>", tabla, re.S)
        ]
        for tabla in re.findall(r"<table\b.*?</table>", pagina, re.S)
    ]


def leer_informe(pagina: str, url: str) -> dict[str, Any]:
    m = re.search(
        r"<title>[^<]*\((\d{2})/(\d{2})/(\d{4})\s*-\s*(\d{1,2}):(\d{2})\s*h", pagina
    )
    if not m:
        raise InformeInvalido("título sin fecha y hora")
    dia, mes, anio, hora, minuto = map(int, m.groups())

    resumen: dict[str, int | None] = {}
    departamentos: list[dict[str, Any]] = []
    for tabla in _tablas(pagina):
        encabezado = next((f for f in tabla if f and f[0].upper() == "DEPARTAMENTO"), None)
        if encabezado is None:
            resumen.update({f[0].upper(): _entero(f[1]) for f in tabla if len(f) == 2})
        elif [c.upper() for c in encabezado[1:3]] == ["EVACUADAS", "AUTOEVACUADAS"]:
            for fila in tabla:
                if len(fila) != 4 or fila is encabezado or fila[0].upper() == "TOTAL":
                    continue
                departamentos.append(dict(zip(
                    ("departamento", "evacuadas", "autoevacuadas", "desplazadas"),
                    (fila[0], *map(_entero, fila[1:])),
                )))

    desplazadas = resumen.get("PERSONAS DESPLAZADAS")
    if desplazadas is None:
        raise InformeInvalido("sin total de personas desplazadas")
    evacuadas = resumen.get("PERSONAS EVACUADAS")
    autoevacuadas = resumen.get("PERSONAS AUTOEVACUADAS")
    inconsistencias: list[str] = []

    desglose_cierra = (
        evacuadas is not None and autoevacuadas is not None
        and evacuadas + autoevacuadas == desplazadas
    )
    if not desglose_cierra:
        if evacuadas is not None or autoevacuadas is not None:
            inconsistencias.append("evacuadas y autoevacuadas no suman el total nacional")
        evacuadas = autoevacuadas = None

    totales = [d["desplazadas"] for d in departamentos]
    departamentos_cierran = None not in totales and sum(totales) == desplazadas
    if not departamentos_cierran:
        inconsistencias.append("los departamentos no suman el total nacional")
        departamentos = []
    if not desglose_cierra and not departamentos_cierran:
        raise InformeInvalido("ninguna suma confirma el total de personas desplazadas")

    for d in departamentos:
        if None in (d["evacuadas"], d["autoevacuadas"]) or (
            d["evacuadas"] + d["autoevacuadas"] != d["desplazadas"]
        ):
            inconsistencias.append(
                f"{d['departamento']}: evacuadas y autoevacuadas no suman su total"
            )
            d["evacuadas"] = d["autoevacuadas"] = None

    return {
        "fecha": datetime(anio, mes, dia, hora, minuto, tzinfo=HORA_LOCAL).isoformat(),
        "url": url,
        "desplazadas": desplazadas,
        "evacuadas": evacuadas,
        "autoevacuadas": autoevacuadas,
        "rutas_cortadas": resumen.get("RUTAS CORTADAS"),
        "departamentos": sorted(departamentos, key=lambda d: -d["desplazadas"]),
        "inconsistencias": inconsistencias,
    }


def combinar(
    previos: list[dict[str, Any]], nuevos: list[dict[str, Any]], ahora: datetime
) -> list[dict[str, Any]]:
    """La versión recién leída gana: SINAE puede corregir un informe publicado."""
    por_url = {i["url"]: i for i in [*previos, *nuevos]}
    desde = ahora - timedelta(days=VENTANA_DIAS)
    return sorted(
        (i for i in por_url.values() if datetime.fromisoformat(i["fecha"]) >= desde),
        key=lambda i: i["fecha"],
    )


def _descargar(url: str) -> str:
    r = requests.get(url, timeout=30, headers={"User-Agent": "Mozilla/5.0"})
    r.raise_for_status()
    r.encoding = "utf-8"
    return r.text


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    ahora = datetime.now(timezone.utc)
    try:
        listado = _descargar(LISTADO_URL)
    except requests.RequestException as exc:
        log.warning("SINAE inaccesible, se conserva el archivo anterior: %s", exc)
        return

    nuevos = []
    for enlace in dict.fromkeys(ENLACE_INFORME.findall(listado)):
        url = urljoin(LISTADO_URL, enlace)
        try:
            nuevos.append(leer_informe(_descargar(url), url))
        except (requests.RequestException, InformeInvalido) as exc:
            log.warning("SINAE: informe omitido (%s): %s", url, exc)
    if not nuevos:
        log.warning("SINAE: ningún informe legible en el listado")

    previos = (
        json.loads(SALIDA.read_text(encoding="utf-8"))["informes"] if SALIDA.exists() else []
    )
    informes = combinar(previos, nuevos, ahora)
    SALIDA.write_text(
        json.dumps(
            {
                "generado": ahora.isoformat(timespec="seconds"),
                "fuente": "SINAE",
                "clasificacion": "oficial",
                "alcance": "eventos meteorológicos adversos; no distingue inundación de otras causas",
                "informes": informes,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    log.info("SINAE: %d informes en la ventana, %d leídos ahora", len(informes), len(nuevos))


if __name__ == "__main__":
    main()
