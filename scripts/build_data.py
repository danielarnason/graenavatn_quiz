#!/usr/bin/env python3
"""Konverterer ornefni-GeoPackage til data/stednavne.geojson (WGS84).

Kun features med tilvist == "Er til" tages med. Koordinaterne transformeres
fra ISN2016 / Lambert 2016 (EPSG:8088) til WGS84 (EPSG:4326) med pyproj.

Brug:
    python3 scripts/build_data.py <sti til .gpkg> [output]

Gpkg-filen åbnes read-only. Kun 2D-geometrier understøttes.
"""
import json
import os
import sqlite3
import struct
import sys

from pyproj import Transformer

LAYERS = {
    "punktar": "punkt",
    "linur": "linje",
    "flakar": "flade",
}

WKB_POINT = 1
WKB_LINESTRING = 2
WKB_POLYGON = 3
WKB_MULTIPOINT = 4
WKB_MULTILINESTRING = 5
WKB_MULTIPOLYGON = 6

ENVELOPE_SIZES = [0, 32, 48, 48, 64]


def read_gpkg_geometry(blob):
    """Returnerer (type, data) hvor data er en liste af dele i lon/lat-form
    efter transformation (sættes af kalderen)."""
    if blob is None:
        return None
    if blob[0:2] != b"GP":
        raise ValueError("Ikke en GeoPackage-geometri")
    flags = blob[3]
    little_endian_header = flags & 0x01
    envelope_indicator = (flags >> 1) & 0x07
    if envelope_indicator > 4:
        raise ValueError("Ugyldig envelope-indikator")
    header_size = 8 + ENVELOPE_SIZES[envelope_indicator]
    if little_endian_header == 0:
        raise ValueError("Big-endian GPKG-header er ikke understøttet")
    return parse_wkb(blob[header_size:])


def parse_wkb(buf):
    order_byte = buf[0]
    if order_byte != 1:
        raise ValueError("Kun little-endian WKB understøttes")
    (geom_type,) = struct.unpack_from("<I", buf, 1)
    if geom_type >= 1000:
        raise ValueError("Z/M-geometrier understøttes ikke")
    return geom_type, buf[5:]


def read_points(buf, offset):
    (n,) = struct.unpack_from("<I", buf, offset)
    offset += 4
    coords = []
    for _ in range(n):
        x, y = struct.unpack_from("<dd", buf, offset)
        coords.append((x, y))
        offset += 16
    return coords, offset


def read_ring(buf, offset):
    return read_points(buf, offset)


def parse_part_point(buf, offset):
    # Sub-geometri: byte order + type + koordinater
    offset += 5
    x, y = struct.unpack_from("<dd", buf, offset)
    return [(x, y)], offset + 16


def parse_part_linestring(buf, offset):
    offset += 5
    return read_points(buf, offset)


def parse_part_polygon(buf, offset):
    offset += 5
    (n_rings,) = struct.unpack_from("<I", buf, offset)
    offset += 4
    rings = []
    for _ in range(n_rings):
        ring, offset = read_ring(buf, offset)
        rings.append(ring)
    return rings, offset


def parse_multi(geom_type, buf):
    """Returnerer liste af dele i projicerede koordinater."""
    (n,) = struct.unpack_from("<I", buf, 0)
    offset = 4
    parts = []
    for _ in range(n):
        if geom_type == WKB_MULTIPOINT:
            pts, offset = parse_part_point(buf, offset)
            parts.append(pts[0])
        elif geom_type == WKB_MULTILINESTRING:
            line, offset = parse_part_linestring(buf, offset)
            parts.append(line)
        elif geom_type == WKB_MULTIPOLYGON:
            rings, offset = parse_part_polygon(buf, offset)
            parts.append(rings)
        else:
            raise ValueError(f"Uventet geometritype {geom_type}")
    return parts


def transform_xy(transformer, x, y):
    lon, lat = transformer.transform(x, y)
    return [round(lon, 6), round(lat, 6)]


def to_geojson_geometry(layer_type, parts, transformer):
    if layer_type == "punkt":
        coords = [transform_xy(transformer, x, y) for (x, y) in parts]
        if len(coords) == 1:
            return {"type": "Point", "coordinates": coords[0]}
        return {"type": "MultiPoint", "coordinates": coords}
    if layer_type == "linje":
        lines = [[transform_xy(transformer, x, y) for (x, y) in line] for line in parts]
        if len(lines) == 1:
            return {"type": "LineString", "coordinates": lines[0]}
        return {"type": "MultiLineString", "coordinates": lines}
    polys = []
    for rings in parts:
        polys.append(
            [[transform_xy(transformer, x, y) for (x, y) in ring] for ring in rings]
        )
    if len(polys) == 1:
        return {"type": "Polygon", "coordinates": polys[0]}
    return {"type": "MultiPolygon", "coordinates": polys}


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    gpkg_path = sys.argv[1]
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(
        os.path.dirname(__file__), "..", "data", "stednavne.geojson"
    )

    uri = f"file:{os.path.abspath(gpkg_path)}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    transformer = Transformer.from_crs("EPSG:8088", "EPSG:4326", always_xy=True)

    features = []
    for table, layer_type in LAYERS.items():
        rows = conn.execute(
            f"SELECT fid, geom, uuid, ornefni, nafnberi, ornefnalysing, ornefnaflokkur "
            f"FROM {table} WHERE tilvist = 'Er til' ORDER BY fid"
        ).fetchall()
        for fid, geom, uuid, name, nafnberi, beskrivelse, flokk in rows:
            geom_type, body = read_gpkg_geometry(geom)
            expected = {
                "punkt": WKB_MULTIPOINT,
                "linje": WKB_MULTILINESTRING,
                "flade": WKB_MULTIPOLYGON,
            }[layer_type]
            # Multi-geometrier pakkes ud; enkeltgeometrier kan også forekomme
            if geom_type != expected:
                single = {
                    "punkt": WKB_POINT,
                    "linje": WKB_LINESTRING,
                    "flade": WKB_POLYGON,
                }[layer_type]
                if geom_type == single:
                    raise ValueError(f"{table}/{fid}: enkeltgeometri ikke håndteret")
                raise ValueError(f"{table}/{fid}: uventet type {geom_type}")
            parts = parse_multi(geom_type, body)
            features.append(
                {
                    "type": "Feature",
                    "id": uuid,
                    "properties": {
                        "name": name,
                        "type": layer_type,
                        "kind": nafnberi,
                        "description": beskrivelse,
                        "flokk": flokk,
                        "source": table,
                    },
                    "geometry": to_geojson_geometry(layer_type, parts, transformer),
                }
            )

    counts = {}
    for f in features:
        counts[f["properties"]["type"]] = counts.get(f["properties"]["type"], 0) + 1
    print(f"Features: {len(features)} {counts}")

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": features}, fh, ensure_ascii=False)
    print(f"Skrevet: {os.path.abspath(out_path)}")


if __name__ == "__main__":
    main()
