# Grænavatn Geoquiz

En geoquiz over stednavne omkring Grænavatn (Grænvetningar), baseret på LMÍs ornefni-data.
Spilleren får 10 tilfældige stednavne, klikker på kortet og får point efter afstand.

## Kør lokalt

Siden henter data med `fetch`, så den skal serveres (ikke åbnes som fil):

```bash
cd graenavatn_quiz
python3 -m http.server 8000
```

Åbn derefter http://localhost:8000.

## Opsæt delt highscore (Supabase)

1. Opret et gratis projekt på supabase.com.
2. Åbn SQL Editor, indsæt indholdet af `supabase/schema.sql`, og kør det.
3. Kopiér **Project URL** og **anon public key** fra Project Settings -> API.
4. Udfyld `SUPABASE_URL` og `SUPABASE_ANON_KEY` i `js/config.js`.

Uden disse værdier gemmes highscore lokalt i browseren.

## Spilregler

- Hver runde giver op til 1000 point. Der er 10 runder, så max 10.000 point.
- **Punkter og linjer:** point = 1000 · e^(−afstand / 500 m).
- **Flader:** klik inde i området giver 1000 point. Udenfor falder point efter afstanden til kanten, med samme formel.
- **Hint:** hvert hint-klik trækker 100 point fra rundens score. Første hint viser objekttypen, andet hint viser beskrivelsen.

Skalaen 500 m justeres med `SCALE_M` i `js/geo.js`. Hint-straffen justeres med `HINT_PENALTY` i samme fil.

## Data

`data/stednavne.geojson` genereres af `scripts/build_data.py` ud fra GeoPackage-filen.
Kun features med `tilvist = "Er til"` tages med (342 stk.: 80 punkter, 62 linjer, 200 flader).
Koordinaterne transformeres fra ISN2016 / Lambert 2016 (EPSG:8088) til WGS84.

```bash
python3 -m pip install pyproj
python3 scripts/build_data.py /sti/til/f721fe15-ornefni.gpkg
```

## Test

```bash
node --test tests/geo.test.mjs
```
