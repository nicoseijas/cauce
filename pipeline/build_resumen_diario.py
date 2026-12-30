"""Resume data/historico/ en un estado por día y por curso.

Alimenta la línea de tiempo de la portada. De cada día local se conserva el
último snapshot, con los mismos factores que Cauce publicó ese día: no se
recalculan ni se rellenan los días sin snapshots.
Salida: web/public/data/resumen_diario.json.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from build_series import HISTORICO, VENTANA_DIAS

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "web" / "public" / "data" / "resumen_diario.json"

# Uruguay no aplica horario de verano desde 2015.
HORA_LOCAL = timezone(timedelta(hours=-3))


def _posiciones(snap: dict[str, Any]) -> dict[str, dict[str, float]]:
    estaciones = list(snap.get("estaciones") or [])
    for red in ("ina", "ana", "sohma"):
        estaciones += (snap.get(red) or {}).get("estaciones", [])
    return {e["nombre"]: {"lat": e["lat"], "lon": e["lon"]} for e in estaciones}


def resumir(snapshots: list[dict[str, Any]]) -> dict[str, Any]:
    """`snapshots` en orden cronológico; el último fija el fin de la ventana."""
    fechados = [
        (datetime.fromisoformat(s["generado"]).astimezone(HORA_LOCAL).date(), s)
        for s in snapshots
    ]
    ultimo = fechados[-1][0]
    desde = ultimo - timedelta(days=VENTANA_DIAS - 1)
    por_dia = {fecha: snap for fecha, snap in fechados if fecha >= desde}

    dias: dict[str, Any] = {}
    estaciones: dict[str, dict[str, float]] = {}
    for fecha, snap in sorted(por_dia.items()):
        cursos = {
            curso: {
                "factor": f["factor"],
                "estacion": f["estacion"],
                "insumo_clasificacion": f["insumo_clasificacion"],
                "fecha_insumo": f.get("fecha_insumo"),
            }
            for curso, f in (snap.get("factores_curso") or {}).items()
        }
        posiciones = _posiciones(snap)
        for f in cursos.values():
            if f["estacion"] in posiciones:
                estaciones[f["estacion"]] = posiciones[f["estacion"]]
        dias[fecha.isoformat()] = {"generado": snap["generado"], "cursos": cursos}

    return {
        "generado": snapshots[-1]["generado"],
        "ventana_dias": VENTANA_DIAS,
        "zona_horaria": "UTC-03:00",
        "criterio": "último snapshot de cada día local; los días sin snapshots se omiten",
        "clasificacion": "estimado",
        "estaciones": estaciones,
        "dias": dias,
    }


def main() -> None:
    # Un día de margen: la carpeta se fecha en UTC y la ventana en hora local.
    recientes = sorted(HISTORICO.rglob("*.json"))
    fin = datetime.strptime("/".join(recientes[-1].parts[-3:])[:10], "%Y/%m/%d")
    corte = (fin - timedelta(days=VENTANA_DIAS + 1)).strftime("%Y/%m/%d")
    snapshots = [
        json.loads(p.read_text(encoding="utf-8"))
        for p in recientes
        if "/".join(p.parts[-3:])[:10] >= corte
    ]
    resumen = resumir(snapshots)
    SALIDA.write_text(
        json.dumps(resumen, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(
        f"{len(snapshots)} snapshots -> {len(resumen['dias'])} días, "
        f"{SALIDA.stat().st_size / 1024:.0f} KB"
    )


if __name__ == "__main__":
    main()
