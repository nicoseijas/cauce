import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

from build_afectaciones import InformeInvalido, combinar, leer_informe  # noqa: E402


def tabla(*filas):
    return "<table>" + "".join(
        "<tr>" + "".join(f"<td><p>{c}</p></td>" for c in f) + "</tr>" for f in filas
    ) + "</table>"


def informe(resumen, departamentos, titulo="29/12/2026 - 17:00 h"):
    return (
        f"<title>Informe de situación por eventos meteorológicos adversos ({titulo}) | SINAE</title>"
        + tabla(*resumen)
        + tabla(("DEPARTAMENTO", "PERSONAS AFECTADAS"), ("Artigas", "9.999"))
        + tabla(("DEPARTAMENTO", "EVACUADAS", "AUTOEVACUADAS", "TOTAL DESPLAZADAS"), *departamentos)
    )


RESUMEN = (
    ("PERSONAS DESPLAZADAS", "1.427"),
    ("PERSONAS EVACUADAS", "415"),
    ("PERSONAS AUTOEVACUADAS", "1.012"),
    ("RUTAS CORTADAS", "3"),
)


class TestInformesSinae(unittest.TestCase):
    def test_lee_totales_y_departamentos(self):
        r = leer_informe(informe(RESUMEN, (
            ("Durazno", "8", "198", "206"),
            ("Artigas", "407", "814", "1.221"),
            ("TOTAL", "415", "1.012", "1.427"),
        )), "u")
        self.assertEqual(r["fecha"], "2026-12-29T17:00:00-03:00")
        self.assertEqual((r["desplazadas"], r["evacuadas"], r["rutas_cortadas"]), (1427, 415, 3))
        self.assertEqual([d["departamento"] for d in r["departamentos"]], ["Artigas", "Durazno"])
        self.assertEqual(r["inconsistencias"], [])

    def test_errata_de_un_departamento_no_se_publica_ni_se_corrige(self):
        # El informe del 29/12/2026 publicó 1.814 autoevacuadas en Artigas.
        r = leer_informe(informe(RESUMEN, (
            ("Artigas", "407", "1.814", "1.221"),
            ("Durazno", "8", "198", "206"),
        )), "u")
        artigas = r["departamentos"][0]
        self.assertEqual(artigas["desplazadas"], 1221)
        self.assertIsNone(artigas["autoevacuadas"])
        self.assertEqual(len(r["inconsistencias"]), 1)

    def test_acepta_resumen_sin_desglose_si_los_departamentos_cierran(self):
        r = leer_informe(informe(
            (("PERSONAS DESPLAZADAS", "13"),), (("Paysandú", "9", "4", "13"),)), "u")
        self.assertEqual(r["desplazadas"], 13)
        self.assertIsNone(r["evacuadas"])
        self.assertEqual(r["inconsistencias"], [])

    def test_rechaza_un_total_que_nada_confirma(self):
        with self.assertRaises(InformeInvalido):
            leer_informe(informe(
                (("PERSONAS DESPLAZADAS", "500"),), (("Artigas", "1", "2", "3"),)), "u")

    def test_una_correccion_reemplaza_y_lo_viejo_se_descarta(self):
        def item(url, fecha, n):
            return {"url": url, "fecha": fecha, "desplazadas": n}

        r = combinar(
            [item("a", "2026-12-28T20:15:00-03:00", 1), item("b", "2026-09-01T10:00:00-03:00", 9)],
            [item("a", "2026-12-28T20:15:00-03:00", 2)],
            datetime(2026, 12, 30, tzinfo=timezone.utc),
        )
        self.assertEqual([i["desplazadas"] for i in r], [2])


if __name__ == "__main__":
    unittest.main()
