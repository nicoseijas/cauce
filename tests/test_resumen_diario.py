import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

from build_resumen_diario import resumir  # noqa: E402


def snapshot(generado: str, factor: float) -> dict:
    return {
        "generado": generado,
        "estaciones": [{"nombre": "Paso A", "lat": -32.0, "lon": -56.0}],
        "ina": None,
        "factores_curso": {
            "Río A": {
                "factor": factor,
                "estacion": "Paso A",
                "insumo_clasificacion": "observado",
                "fecha_insumo": generado,
            }
        },
    }


class TestResumenDiario(unittest.TestCase):
    def test_conserva_el_ultimo_snapshot_del_dia_local(self):
        # 02:00 UTC del 11 todavía es el 10 en Uruguay.
        r = resumir([
            snapshot("2026-12-10T12:00:00+00:00", 1.0),
            snapshot("2026-12-11T02:00:00+00:00", 2.0),
            snapshot("2026-12-11T12:00:00+00:00", 3.0),
        ])
        factores = {d: v["cursos"]["Río A"]["factor"] for d, v in r["dias"].items()}
        self.assertEqual(factores, {"2026-12-10": 2.0, "2026-12-11": 3.0})
        self.assertEqual(r["estaciones"], {"Paso A": {"lat": -32.0, "lon": -56.0}})

    def test_no_rellena_dias_sin_snapshots(self):
        r = resumir([
            snapshot("2026-12-10T12:00:00+00:00", 1.0),
            snapshot("2026-12-14T12:00:00+00:00", 2.0),
        ])
        self.assertEqual(list(r["dias"]), ["2026-12-10", "2026-12-14"])

    def test_descarta_lo_anterior_a_la_ventana(self):
        r = resumir([
            snapshot("2026-10-01T12:00:00+00:00", 1.0),
            snapshot("2026-12-14T12:00:00+00:00", 2.0),
        ])
        self.assertEqual(list(r["dias"]), ["2026-12-14"])


if __name__ == "__main__":
    unittest.main()
