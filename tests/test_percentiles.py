import sys
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

from build_estado import leer_estaciones_dcrs  # noqa: E402
from build_percentiles import cuantil, resumir_estacion  # noqa: E402


def serie(anios: range, valor=lambda d: float(d.year), calidad="Dato aceptado"):
    dia, fin = date(anios.start, 1, 1), date(anios.stop, 1, 1)
    while dia < fin:
        yield dia, valor(dia), calidad
        dia += timedelta(days=1)


class PercentilesTest(unittest.TestCase):
    def test_cuantil_interpola(self):
        self.assertEqual(cuantil([0.0, 10.0], 25), 2.5)
        self.assertEqual(cuantil([1.0, 2.0, 3.0], 50), 2.0)

    def test_exige_veinte_anios(self):
        self.assertIsNone(resumir_estacion(list(serie(range(2000, 2019))), 2025))
        self.assertIsNotNone(resumir_estacion(list(serie(range(2000, 2021))), 2025))

    def test_excluye_el_anio_en_curso_y_los_dudosos(self):
        datos = list(serie(range(1990, 2025))) + list(serie(range(2026, 2027), lambda _: 9e9))
        datos += list(serie(range(2025, 2026), lambda _: 8e9, "Dato dudoso"))
        resumen = resumir_estacion(datos, 2025)
        self.assertEqual(max(t["max"] for t in resumen["tramos"]), 2024.0)

    def test_la_ventana_cruza_fin_de_anio(self):
        # Caudal alto solo en enero: el tramo de fines de diciembre debe verlo.
        datos = list(serie(range(1990, 2025), lambda d: 100.0 if d.month == 1 else 1.0))
        diciembre = resumir_estacion(datos, 2025)["tramos"][-1]
        self.assertEqual((diciembre["min"], diciembre["max"]), (1.0, 100.0))


class DefesaCivilRSTest(unittest.TestCase):
    ahora = datetime(2026, 12, 30, 14, 40, tzinfo=timezone.utc)

    def respuesta(self, codigo="DCRS-00049", nivel=1.83, valido=True):
        return {"data": {"tags_data": {"qualle_meteorologia": [{
            "codigo": codigo,
            "timestamp": "2026-12-30T11:10:00.000",
            "position": {"latitude": -33.4979, "longitude": -53.4359},
            "data": {"rio": {
                "rio_nivel": None if nivel is None else {"value": nivel},
                "homologacao": {"relacao": {"valido": {"value": valido}}},
            }},
        }]}}}

    def test_interpreta_la_hora_de_brasilia(self):
        [e] = leer_estaciones_dcrs(self.respuesta(), self.ahora)
        self.assertEqual((e["id"], e["nivel"]), ("dcrs-00049", 1.83))
        self.assertEqual((e["nivel_fecha"], e["nivel_horas"]), ("2026-12-30T11:10-03:00", 0.5))

    def test_omite_lecturas_no_homologadas_o_ausentes(self):
        self.assertEqual(leer_estaciones_dcrs(self.respuesta(valido=False), self.ahora), [])
        self.assertEqual(leer_estaciones_dcrs(self.respuesta(nivel=None), self.ahora), [])

    def test_ignora_estaciones_no_elegidas(self):
        self.assertEqual(leer_estaciones_dcrs(self.respuesta(codigo="DCRS-00001"), self.ahora), [])


if __name__ == "__main__":
    unittest.main()
