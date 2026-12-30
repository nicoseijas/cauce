# Fuentes de datos

Inventario relevado y verificado el 2026-08-20. "VERIFICADO" = la URL se
consultó directamente y respondió como se describe; "NO VERIFICADO" = afirmado
por documentación o buscadores.

Nota transversal: `www.ambiente.gub.uy` sirve una cadena TLS incompleta (falta
el certificado intermedio). Los clientes HTTP estrictos fallan la validación;
hay que inyectar la cadena o tolerar la verificación explícitamente (el
scraper existente usa `verify=False`).

## 1. GeoServer DINAGUA (WFS) — fuente principal — VERIFICADO

- Endpoint: `https://www.ambiente.gub.uy/dinagua-gs/wfs`
  (también responde en `/dinagua-gs/dinagua/ows`).
- Sin autenticación, salida `application/json` (GeoJSON).
- Usar WFS 1.1.0 para las vistas sin clave primaria (2.0.0 falla); paginar por
  rangos de `id` con `CQL_FILTER` (resuelto en `pipeline/wfs.py`).

### Capas clave

| Capa | Contenido | Estado |
|---|---|---|
| `dinagua:V_Catalogo_publica` | **~100 estaciones hidrométricas** con `Nombre`, `Tipo` (hidrométrica/limnimétrica), `Curso`, `LAT`/`LONG`, área de cuenca, cota cero, y `ultimo_valor`/`ultima_fecha` (nivel), `ultimo_caudal`/`ultima_caudal_fecha` (caudal m³/s), `diasnivel`/`diascaudal` (antigüedad) | Funciona. **Es la única vía programática a datos actuales de caudal/nivel de Uruguay** |
| `dinagua:shp_cursos` | Red de cursos de agua: **13.678 tramos** MultiLineString con `nombre_2`, `long` (km), `clase` (jerarquía), `codigo5` | Funciona (verificado con GetFeature). Sin atributos de caudal. CRS proyectado (confirmar EPSG al descargar) |
| `dinagua:shp_cuencas_nivel1..5` | Cuencas hidrográficas en 5 niveles | Funciona; niveles 1 y 2 descargados en `data/raw/` |
| `dinagua:sdh_estaciones` | Misma info de estaciones con `id_cuenca_nivel5` | **Rota**: el servidor falla con "No code EPSG:94309" incluso pidiendo solo atributos. Usar `V_Catalogo_publica` |
| `dinagua:shp_espejos_de_agua`, `shp_esteros_banados` | Lagos, embalses, bañados | No probadas; mismas convenciones |
| `V_Pozos_publica`, `V_Tomas_publica`, `V_Embalses_publica`, `V_Usos_*_publica` | Aprovechamientos de agua (permisos) | Funcionan; no necesarias para el mapa de caudales |

### Advertencia de frescura

La frescura de `V_Catalogo_publica` es heterogénea: los **niveles** están casi
al día en muchas estaciones; los **caudales** publicados pueden tener años de
rezago en algunas (ej. Mercedes con caudal de 2020). Es un snapshot de "último
valor", no una serie temporal. El pipeline debe filtrar por antigüedad.

## 2. SIH y telemetría DINAGUA — sin API pública — VERIFICADO

- **Series históricas** (verificado el 2026-12-30):
  `https://www.ambiente.gub.uy/SIH/paginas/sdh/consultaHDMCApublic.xhtml`.
  Formulario JSF público, sin autenticación, con exportación a CSV de nivel y
  caudal en escala horaria, diaria, mensual o anual. La mayoría de las
  estaciones de caudal arranca en 1980 y cada valor trae índice de calidad y de
  revisión. El campo `ID Estación` del WFS es el código de estación del
  formulario. `pipeline/build_percentiles.py` lo usa a mano, una vez por año:
  al no ser una API, no conviene que la actualización periódica dependa de él.

- Visualizador SIH: `https://www.ambiente.gub.uy/SIH/paginas/visualizador/visualizador.xhtml`
  (JSF/PrimeFaces con sesión; semáforo de frescura <24 h / 24–48 h / >48 h;
  confirma que la red telemétrica transmite casi en tiempo real). Scrapearlo
  es frágil; no usar como fuente primaria.
- Panel interno: `https://www.ambiente.gub.uy/informacion_hidrica/componentes/tablaCards.php`
  (HTML sin auth, estado de envío de estaciones el mismo día) y
  `tablasValores.php?ID=<código>` (lecturas por sensor). Endpoints internos
  sin garantía de estabilidad — solo como diagnóstico.
- Contacto oficial para pedir API/series/curvas de gasto:
  `dinagua.servicios@ambiente.gub.uy`.

## 3. Salto Grande (CTM) — caudal horario del bajo río Uruguay — VERIFICADO

- `https://www.saltogrande.org/datos_operativos.php` — niveles de embalse y
  restitución, actualización horaria.
- `https://www.saltogrande.org/datos_horarios.php` — **caudal turbinado y
  vertido en m³/s**, navegable al pasado con `?fh=YYYY-MM-DD+HH:00:00`.
  HTML renderizado en servidor, sin JS: scraping simple y estable; el
  histórico se reconstruye iterando `fh`.
- Turbinado + vertido ≈ caudal real del río Uruguay aguas abajo de la represa.
- Licencia/términos no declarados.

## 4. INA Argentina — la mejor API REST de la región — VERIFICADO

- Base: `https://alerta.ina.gob.ar/pub/datos/` (REST, JSON/GeoJSON/CSV, sin
  autenticación). GUI de ayuda: `https://alerta.ina.gob.ar/pub/gui/apibase`.
- Endpoints: `/estaciones` (con lat/lon, río, niveles de alerta/evacuación),
  `/series`, `/datos` (observaciones), `/datosProno` (pronósticos),
  `/variables`.
- Cubre la cuenca del Plata incluido el **río Uruguay** (alturas y caudales);
  pronósticos del río Uruguay lunes/miércoles/viernes.
- Para el litoral (frontera oeste) es la vía programática más sólida.

## 5. CARU — alturas de puertos del río Uruguay — VERIFICADO, frágil

- App enlazada desde `caru.org.uy`:
  `http://190.0.152.194:8080/alturas/web/user/alturas` (HTTP plano sobre IP).
- Tabla HTML con alturas de ~15 puertos (Bella Unión, Salto, Paysandú,
  Concordia, Colón, etc.), registros del día en períodos de 6/12/24 h con
  tendencia. Sin JSON. Usar solo como respaldo, con tolerancia a caída.

## 6. INUMET — precipitación — VERIFICADO

- Vía CKAN (`catalogodatos.gub.uy`), datasets
  `inumet-observaciones-meteorologicas-*`: precipitación puntual **horaria**
  de estaciones automáticas, CSV/XML, **actualización diaria** (verificado
  modificado el mismo 2026-08-20). Licencia odc-uy.
- Descarga directa de recurso CSV sin auth. El recurso se resuelve por
  `package_show`, tomando el CSV modificado más recientemente: en diciembre de
  2026 INUMET creó recursos nuevos y dejó los anteriores congelados en el
  2026-12-13. No existe API REST propia de
  INUMET (`api.inumet.gub.uy` no resuelve).
- Complemento INIA GRAS vía CKAN (`inia-precipitacion-temps-extremas-{le,lb,
  tb,sg,tyt}`): pluviómetro **diario** (09 a 09 h), un CSV por año,
  actualización diaria (verificado 2026-08-21). El recurso del año se
  resuelve por `package_show`; coordenadas en el JSON de metadatos de cada
  dataset. Licencia odc-uy.

## 7. CKAN catalogodatos.gub.uy — histórico — VERIFICADO

- API CKAN estándar sin auth:
  `https://catalogodatos.gub.uy/api/3/action/package_search?q=...`.
  El buscador no hace stemming ("caudales" da 0; "niveles" y "DINAGUA" sí).
- `ambiente-dinagua-mediciones-de-nivel-2017/2018/2019`: CSV de niveles,
  congelados desde 2022. **No hay datasets de caudal en CKAN**; los caudales
  históricos se exportan desde el SIH (sección 2).
- `pipeline/build_validacion_activacion.py` conserva para cada CSV la URL
  exacta, bytes y SHA-256. La hora no incluye zona horaria en los archivos y
  se publica como hora local *naive*, sin inventar una conversión. La unidad
  de contraste es el evento completo dentro de la subcuenca, nunca una
  partición aleatoria de observaciones.

## 8. Fuentes regionales y costeras — VERIFICADO

- **UTE** publica una previsión determinista de niveles y caudales del río
  Negro a 7 días. El portal requiere obtener primero una cookie de sesión
  anónima; no publica probabilidad ni incertidumbre. Es pronóstico, no una
  observación de operación en vivo.
- **ANA (Brasil)** entrega nivel, caudal y lluvia por un WebService SOAP para
  estaciones de cuencas compartidas. Es un servicio legado: ANA anunció que
  lo mantendría solo hasta el 2026-06-30 y solicita migrar a la nueva API
  autenticada. El endpoint todavía respondió al snapshot del 2026-08-22,
  pero debe considerarse sin garantía de continuidad y la UI debe exhibir su
  caída si deja de hacerlo.
- **SOHMA** publica observaciones de mareógrafos cada 5 minutos en
  `https://meteo.armada.mil.uy/`. El pipeline usa Punta Lobos y La Paloma; las
  coordenadas son aproximadas porque la página fuente no las incluye. Son una
  señal costera/estuarina, separada de la inundación fluvial y del drenaje
  pluvial urbano.
- **Defesa Civil RS (Brasil)** publica cada 5 minutos el nivel de 130
  estaciones por una API GraphQL documentada en
  `https://sistemas.defesacivil.rs.gov.br/api-redehidrometeorologica`. Solo
  acepta dos consultas de texto fijo; límites observados: 120 pedidos por
  minuto y 15 por minuto para `historic`, que conserva 3 meses. El pipeline usa
  Santa Vitória do Palmar (Laguna Merín) y Jaguarão (río Yaguarón). Los niveles
  son altimétricos sobre el datum **Imbituba**: no se comparan con las escalas
  uruguayas sin una transformación documentada. Las lecturas no homologadas se
  descartan. `data/referencia/niveles_defesa_civil_rs.csv` guarda los niveles
  horarios de octubre a diciembre de 2026, anteriores a la integración.

## 9. Geometría de la red hidrográfica

| Fuente | Rol | Estado |
|---|---|---|
| **HydroRIVERS v1.0** (`https://data.hydrosheds.org/file/HydroRIVERS/HydroRIVERS_v10_sa_shp.zip`, 95 MB Sudamérica) | **Base del mapa animado**: cada tramo trae caudal medio de largo plazo (`DIS_AV_CMS`, m³/s — confirmar nombre de columna en el PDF técnico), orden de Strahler (`ORD_STRA`) y área drenada (`UPLAND_SKM`). Es lo que usa el mapa de referencia | VERIFICADO (descarga); licencia libre con atribución, incluye uso comercial |
| `dinagua:shp_cursos` (WFS §1) | Nombres locales y jerarquía nacional; join con estaciones por nombre de curso | VERIFICADO |
| IDEuy hidrografía 1:10.000 (CKAN `ide-hidrografia-nacional-y-urbana` → el GeoJSON es una grilla índice; cada feature trae `descarga_zip` hacia `https://visualizador.ide.uy/descargas/datos/Hidrografia/Nacional/<CUENCA>.zip`) | Detalle estético en zooms altos. Sin caudal ni acumulación de flujo | VERIFICADO (mecanismo de descarga) |
| MTOP GeoServer (`https://geoservicios.mtop.gub.uy/geoserver/`, capas `hidro_pl`, `hidro_pg`, `v_cursos_nav_flot`) | Alternativa de referencia; sin caudal | VERIFICADO |
| OSM/Geofabrik (`uruguay-latest.osm.pbf`) | Complemento; topología inconsistente | NO VERIFICADO |

## 10. Riesgo de inundación — GeoServer DINAGUA — VERIFICADO

Mismo endpoint WFS de §1. Verificado el 2026-08-20 con GetFeature; estas capas
son la base del "modo creciente" del mapa.

| Capa | Contenido | Verificación |
|---|---|---|
| `dinagua:curvas_tr` | **238 polígonos de mancha de inundación por período de retorno** (`tipo_curva`: "10 años", "100 años", …) por ciudad y curso, con `cota_local`, `cota_oficial`, fuente del estudio hidráulico. Ej.: Río Santa Lucía Tr100, Cañada Blanco Tr10 | Funciona |
| `dinagua:curvas_cri` | **82 polígonos de inundaciones reales registradas** (CRI), con `fecha_evento` y cotas. Ej.: Río Yí en Durazno jun-2019, Olimar/Yerbal en Treinta y Tres 2007. Fuentes: FAU sensores remotos, CECOED, ITU-UdelaR | Funciona |
| `dinagua:localidades_amenazas` | 554 localidades con flags de amenaza: `ribera`, `canadas`, `drenaje`, `presas`, `accesibilidad`, `costas` + total | Funciona |
| `dinagua:problemas_drenaje` | 1.925 polígonos urbanos con conflictos de drenaje pluvial (inundación de viviendas/calles) | Funciona |
| `dinagua:curvas_costas` | Escenarios costeros (marejada/nivel del mar), **281.023 features** — requiere tiling sí o sí | Funciona (volumen enorme) |
| `dinagua:localidades_tr`, `localidades_cri`, `localidades_mdr`, `localidades_ndri` | Índices por localidad de los productos anteriores (mapas de riesgo, drenaje) | No probadas en detalle |
| `dinagua:shp_areas_inf` | Presunta capa de áreas inundables | **Rota** (respuesta no-JSON), investigar |

Limitaciones:

- `curvas_tr`/`curvas_cri` cubren solo las ciudades y cursos estudiados por
  DINAGUA (Inundaciones y Drenaje Urbano), no todo el país. Inventariar la
  cobertura real (lista de localidades y qué Tr tiene cada una) es tarea de
  pipeline.
- Las cotas (`cota_local`/`cota_oficial`) permiten cruzar con el nivel actual
  de las estaciones (§1) para saber qué mancha está activa o cerca de
  activarse — verificar que el datum coincida con la "Cota Cero (Wh)" del
  catálogo de estaciones antes de comparar.
- Las manchas se clasifican y evalúan por mecanismo: fluvial, pluvial urbana y
  costera/estuarina. Una localidad con mecanismos mezclados queda bloqueada
  hasta separarlos. Un piezómetro no es una estación superficial y no puede
  activar una mancha fluvial o pluvial.
- Para zonas sin estudio oficial, una estimación nacional exige modelado
  propio (ver HAND en `02-arquitectura.md`); el MDT nacional de IDEuy
  (vuelo 2017/18) es el insumo — NO VERIFICADA su descarga en este
  relevamiento.

## 11. SINAE — personas desplazadas — VERIFICADO, frágil

Revisado el 2026-12-30. SINAE publica informes de situación durante los eventos
meteorológicos adversos, como páginas HTML con tablas por departamento y sin
API. `pipeline/build_afectaciones.py` los lee desde el listado de publicaciones.

- Las cifras se contrastan entre sí. El informe del 29/12/2026 publica 1.814
  autoevacuadas en Artigas, pero su total departamental y el nacional dan 814:
  ese desglose se omite y se declara, no se corrige.
- Cubren todo evento adverso, no solo inundaciones.
- Rutas cortadas: tablero ArcGIS cuyo servidor presenta un certificado que no
  valida; se enlaza, no se consume. Datos diarios de El Niño: tablero Power BI.
- Histórico de eventos: la página exige permiso. Serviría para validar por
  eventos completos; habría que solicitarlo.
- En datos abiertos solo hay incendios (2022).

## 12. Huecos confirmados

1. **No existe API pública de caudales en tiempo real de Uruguay.** Lo más
   cercano es el "último valor" del WFS de DINAGUA.
2. **Las series de caudal no tienen API**: se exportan desde el formulario del
   SIH (sección 2). El proyecto persiste sus propios snapshots para la ventana
   reciente.
3. **UTE no ofrece una API de observaciones operativas en vivo de sus
   represas** (Bonete, Baygorria, Palmar). Sí publica una previsión web a 7
   días, sin probabilidad ni incertidumbre; como respaldo quedan informes PDF
   de ADME o estaciones DINAGUA sobre el río Negro.
4. **Las curvas de gasto (nivel→caudal) no son públicas**: convertir nivel a
   caudal exige pedirlas a DINAGUA o usar heurísticas declaradas como tales.
5. No hay una fuente abierta única de CARP/Río de la Plata. SOHMA aporta
   mareógrafos en vivo e INA alturas argentinas, con referencias verticales y
   coberturas distintas que no deben fusionarse como si fueran equivalentes.
6. **Arroyos de Maldonado y Rocha sin lecturas vigentes** (2026-12-30). Varias
   estaciones de DINAGUA dejaron de reportar: arroyo Maldonado (abril de 2024),
   San Carlos (agosto de 2024), laguna de Castillos (diciembre de 2024), Paso
   Averías (julio de 2025) y arroyo Rocha (octubre de 2026). Una revisión parcial
   de las intendencias de la zona no encontró redes de nivel propias publicadas;
   Treinta y Tres informa la altura del Olimar en comunicados, solo en crecidas.
