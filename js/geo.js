// Rene geo- og scoringsfunktioner. Ingen DOM-afhængigheder, så de kan testes i node.
// Koordinater er [lon, lat] i WGS84.

export const MAX_POINTS = 1000;
// Skala i meter for eksponentiel pointfald. Points = 1000 * exp(-d / SCALE_M).
export const SCALE_M = 500;
export const HINT_PENALTY = 100;

const EARTH_R = 6371008.8; // middelradius i meter
const toRad = (deg) => (deg * Math.PI) / 180;

// Stor-cirkel afstand i meter mellem to [lon, lat]-punkter.
export function haversineM(a, b) {
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Afstand fra punkt p til linjestykket a-b, i en lokal planær tilnærmelse
// omkring p (tilstrækkeligt præcist for de små afstande i dette spil).
// Returnerer { distance, point } hvor point er det nærmeste punkt på segmentet.
export function distanceToSegmentM(p, a, b) {
  const cosLat = Math.cos(toRad(p[1]));
  const toXY = (q) => [
    toRad(q[0] - p[0]) * EARTH_R * cosLat,
    toRad(q[1] - p[1]) * EARTH_R,
  ];
  const [ax, ay] = toXY(a);
  const [bx, by] = toXY(b);
  // p er origo i dette koordinatsystem
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : -(ax * dx + ay * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const distance = Math.hypot(cx, cy);
  const point = [
    p[0] + (cx / (EARTH_R * cosLat)) * (180 / Math.PI),
    p[1] + (cy / EARTH_R) * (180 / Math.PI),
  ];
  return { distance, point };
}

// Nærmeste punkt på en polyline (liste af [lon, lat]).
export function nearestOnLine(p, coords) {
  let best = null;
  for (let i = 0; i < coords.length - 1; i++) {
    const r = distanceToSegmentM(p, coords[i], coords[i + 1]);
    if (!best || r.distance < best.distance) best = r;
  }
  if (!best && coords.length === 1) {
    return { distance: haversineM(p, coords[0]), point: coords[0] };
  }
  return best;
}

// Ray casting for ét ring. Ring er liste af [lon, lat], lukket eller ikke.
export function pointInRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      yi > p[1] !== yj > p[1] &&
      p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

// Polygon som liste af rings: første er ydre ring, resten er huller.
export function pointInPolygonRings(p, rings) {
  if (!pointInRing(p, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(p, rings[i])) return false;
  }
  return true;
}

// Normaliserer et GeoJSON-geometri-objekt til lister af dele.
export function geometryParts(geometry) {
  switch (geometry.type) {
    case "Point":
      return { kind: "point", parts: [[geometry.coordinates]] };
    case "MultiPoint":
      return { kind: "point", parts: geometry.coordinates.map((c) => [c]) };
    case "LineString":
      return { kind: "line", parts: [geometry.coordinates] };
    case "MultiLineString":
      return { kind: "line", parts: geometry.coordinates };
    case "Polygon":
      return { kind: "polygon", parts: [geometry.coordinates] };
    case "MultiPolygon":
      return { kind: "polygon", parts: geometry.coordinates };
    default:
      throw new Error(`Ukendt geometritype: ${geometry.type}`);
  }
}

// Points for en given afstand. Eksponentielt fald.
export function pointsForDistance(distanceM) {
  return Math.round(MAX_POINTS * Math.exp(-distanceM / SCALE_M));
}

// Evaluerer et klik mod et feature.
// Returnerer { distance, points, target, inside } hvor target er det rigtige sted
// (punkt, eller nærmeste punkt på linje/kant) og inside er true for flade ramt.
export function evaluateGuess(feature, click) {
  const { kind, parts } = geometryParts(feature.geometry);

  if (kind === "point") {
    let best = null;
    for (const [c] of parts) {
      const d = haversineM(click, c);
      if (!best || d < best.distance) best = { distance: d, point: c };
    }
    return {
      distance: best.distance,
      points: pointsForDistance(best.distance),
      target: best.point,
      inside: false,
    };
  }

  if (kind === "line") {
    let best = null;
    for (const line of parts) {
      const r = nearestOnLine(click, line);
      if (!best || r.distance < best.distance) best = r;
    }
    return {
      distance: best.distance,
      points: pointsForDistance(best.distance),
      target: best.point,
      inside: false,
    };
  }

  // Flade: inde i polygon giver fuldt point. Udenfor giver fald efter afstand til kant.
  const inside = parts.some((rings) => pointInPolygonRings(click, rings));
  if (inside) {
    return { distance: 0, points: MAX_POINTS, target: click, inside: true };
  }
  let best = null;
  for (const rings of parts) {
    for (const ring of rings) {
      for (let i = 0; i < ring.length - 1; i++) {
        const r = distanceToSegmentM(click, ring[i], ring[i + 1]);
        if (!best || r.distance < best.distance) best = r;
      }
    }
  }
  return {
    distance: best.distance,
    points: pointsForDistance(best.distance),
    target: best.point,
    inside: false,
  };
}

// Rundens endelige score efter hint-straffe. Kan ikke gå under 0.
export function applyHints(points, hintsUsed) {
  return Math.max(0, points - hintsUsed * HINT_PENALTY);
}

// Tilfældig udvælgelse af n unikke features (Fisher-Yates på en kopi).
export function pickRandom(items, n, rng = Math.random) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(n, copy.length));
}
