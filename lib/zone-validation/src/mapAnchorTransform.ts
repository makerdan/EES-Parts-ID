/**
 * Shared affine calibration helpers for warehouse zone overlays.
 *
 * The matrix maps stored/world zone coordinates to floor-plan SVG coordinates:
 *
 *   x' = a * x + c * y + e
 *   y' = b * x + d * y + f
 *
 * Zone editors use the safe inverse helper to turn floor-plan pointer
 * coordinates back into the stored/world coordinate space before editing.
 */

export interface AnchorPoint {
  id: number | string;
  name: string;
  svgX: number;
  svgY: number;
  worldX: number;
  worldY: number;
}

export interface AffineMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface AffinePoint {
  x: number;
  y: number;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Normalize the public anchor response without allowing malformed values into
 * the matrix solver. Invalid entries are discarded; if that leaves fewer than
 * three usable anchors, computeAnchorTransform safely falls back to identity.
 */
export function normalizeAnchorPoints(raw: unknown): Array<AnchorPoint> {
  if (!Array.isArray(raw)) return [];

  return raw.flatMap((value, index): Array<AnchorPoint> => {
    if (!value || typeof value !== "object") return [];
    const record = value as Record<string, unknown>;
    if (
      !isFiniteNumber(record.svgX) ||
      !isFiniteNumber(record.svgY) ||
      !isFiniteNumber(record.worldX) ||
      !isFiniteNumber(record.worldY)
    ) {
      return [];
    }

    return [{
      id:
        typeof record.id === "number" || typeof record.id === "string"
          ? record.id
          : index + 1,
      name: typeof record.name === "string" ? record.name : "",
      svgX: record.svgX,
      svgY: record.svgY,
      worldX: record.worldX,
      worldY: record.worldY,
    }];
  });
}

/**
 * Solve a 3×3 linear system A·x = b using Cramer's rule.
 * Returns null when det(A) ≈ 0 (singular / near-singular matrix).
 */
function solveLinear3(
  A: [[number, number, number], [number, number, number], [number, number, number]],
  b: [number, number, number],
): [number, number, number] | null {
  const det =
    A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) -
    A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) +
    A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);

  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;

  const detX =
    b[0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) -
    A[0][1] * (b[1] * A[2][2] - A[1][2] * b[2]) +
    A[0][2] * (b[1] * A[2][1] - A[1][1] * b[2]);

  const detY =
    A[0][0] * (b[1] * A[2][2] - A[1][2] * b[2]) -
    b[0] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) +
    A[0][2] * (A[1][0] * b[2] - b[1] * A[2][0]);

  const detZ =
    A[0][0] * (A[1][1] * b[2] - b[1] * A[2][1]) -
    A[0][1] * (A[1][0] * b[2] - b[1] * A[2][0]) +
    b[0] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);

  const result: [number, number, number] = [detX / det, detY / det, detZ / det];
  return result.every(Number.isFinite) ? result : null;
}

/**
 * Compute the affine matrix from the first three anchor pairs.
 *
 * Returns null when fewer than three anchors are supplied, an anchor contains
 * a non-finite coordinate, the source points are degenerate, or the resulting
 * SVG transform has no safe inverse.
 */
export function computeAnchorTransform(anchors: Array<AnchorPoint>): AffineMatrix | null {
  if (anchors.length < 3) return null;

  const [p1, p2, p3] = anchors;
  if (p1 === undefined || p2 === undefined || p3 === undefined) return null;
  const points = [p1, p2, p3];
  if (
    points.some((point) =>
      ![
        point.svgX,
        point.svgY,
        point.worldX,
        point.worldY,
      ].every(Number.isFinite),
    )
  ) {
    return null;
  }

  const M: [[number, number, number], [number, number, number], [number, number, number]] = [
    [p1.worldX, p1.worldY, 1],
    [p2.worldX, p2.worldY, 1],
    [p3.worldX, p3.worldY, 1],
  ];

  const row1 = solveLinear3(M, [p1.svgX, p2.svgX, p3.svgX]);
  if (row1 === null) return null;
  const row2 = solveLinear3(M, [p1.svgY, p2.svgY, p3.svgY]);
  if (row2 === null) return null;

  const matrix: AffineMatrix = {
    a: row1[0],
    c: row1[1],
    e: row1[2],
    b: row2[0],
    d: row2[1],
    f: row2[2],
  };
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9) return null;
  return matrix;
}

/**
 * Convert a floor-plan SVG point back into stored/world coordinates.
 * Returns null for a non-invertible or otherwise unsafe matrix.
 */
export function inverseAnchorPoint(
  matrix: AffineMatrix | null | undefined,
  point: AffinePoint,
): AffinePoint | null {
  if (!matrix || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return matrix ? null : point;
  }
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9) return null;

  const dx = point.x - matrix.e;
  const dy = point.y - matrix.f;
  const result = {
    x: (matrix.d * dx - matrix.c * dy) / determinant,
    y: (-matrix.b * dx + matrix.a * dy) / determinant,
  };
  return Number.isFinite(result.x) && Number.isFinite(result.y) ? result : null;
}

/**
 * Format an AffineMatrix as an SVG matrix(a,b,c,d,e,f) transform string.
 */
export function matrixToSvgString(matrix: AffineMatrix): string {
  const format = (value: number) => parseFloat(value.toFixed(6));
  return `matrix(${format(matrix.a)},${format(matrix.b)},${format(matrix.c)},${format(matrix.d)},${format(matrix.e)},${format(matrix.f)})`;
}

export interface ZonePlacementInput {
  svg: string;
  zones: ReadonlyArray<{ svgX: number; svgY: number; svgWidth: number; svgHeight: number }>;
  anchors: ReadonlyArray<AnchorPoint>;
  alignment: { translateX: number; translateY: number; scale: number };
}

export interface ZonePlacement {
  matrix: AffineMatrix;
  anchorsActive: boolean;
  warning: string | null;
  unsafe: boolean;
}

const IDENTITY: AffineMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** Pure render-time placement; never mutates zones or calibration records. */
export function resolveZonePlacement({ svg, zones, anchors, alignment }: ZonePlacementInput): ZonePlacement {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? "";
  const frame = /viewBox\s*=\s*["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)\s*["']/i.exec(root);
  const width = frame ? Number(frame[3]) : NaN;
  const height = frame ? Number(frame[4]) : NaN;
  const align = Number.isFinite(alignment.scale) && alignment.scale >= 0.1 && alignment.scale <= 5 &&
    Number.isFinite(alignment.translateX) && Number.isFinite(alignment.translateY) &&
    Math.abs(alignment.translateX) <= 10000 && Math.abs(alignment.translateY) <= 10000
    ? alignment : { translateX: 0, translateY: 0, scale: 1 };
  const inner: AffineMatrix = { a: align.scale, b: 0, c: 0, d: align.scale, e: align.translateX, f: align.translateY };
  const anchor = computeAnchorTransform([...anchors]);
  const compose = (outer: AffineMatrix): AffineMatrix => ({
    a: outer.a * inner.a, b: outer.b * inner.a, c: outer.c * inner.d, d: outer.d * inner.d,
    e: outer.a * inner.e + outer.c * inner.f + outer.e,
    f: outer.b * inner.e + outer.d * inner.f + outer.f,
  });
  // This *specific* corrected floor plan wraps the old 7329×4997 artwork in
  // a scale group. Some saved zones still occupy that original drawing frame.
  // Never infer a conversion merely from an arbitrary uploaded SVG's dimensions.
  const legacy = /id\s*=\s*["']svg1["']/i.test(root)
    ? /<g\s+transform\s*=\s*["']scale\(\s*(0\.49014270)\s+(0\.49174953)\s*\)["']/i.exec(svg.slice(root.length, root.length + 300))
    : null;
  const legacyMatrix: AffineMatrix | null = legacy
    ? { a: Number(legacy[1]), b: 0, c: 0, d: Number(legacy[2]), e: 0, f: 0 }
    : null;
  const coverage = (matrix: AffineMatrix): number => {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !zones.length) return 1;
    return zones.filter(zone => {
      const x = zone.svgX + zone.svgWidth / 2;
      const y = zone.svgY + zone.svgHeight / 2;
      const px = matrix.a * x + matrix.c * y + matrix.e;
      const py = matrix.b * x + matrix.d * y + matrix.f;
      return px >= 0 && px <= width && py >= 0 && py <= height;
    }).length / zones.length;
  };
  const direct = compose(anchor ?? IDENTITY);
  const legacyPlacement = legacyMatrix ? compose(legacyMatrix) : null;
  if (legacyPlacement && zones.length >= 3 && coverage(direct) < 0.5 && coverage(legacyPlacement) >= 0.9) {
    return {
      matrix: legacyPlacement,
      anchorsActive: false,
      warning: anchors.length
        ? "Saved anchors do not match this floor plan. Using the original drawing frame; review them in Anchor Calibration."
        : "Using the original drawing frame. Add anchors in Anchor Calibration to confirm placement.",
      unsafe: false,
    };
  }
  const unsafe = zones.length >= 3 && coverage(direct) < 0.5;
  return {
    matrix: direct,
    anchorsActive: anchor !== null && !unsafe,
    warning: unsafe
      ? "Zone placement cannot be verified against this floor plan. Review it in Anchor Calibration."
      : anchors.length > 0 && anchor === null
      ? "Saved anchors are incomplete or unusable. Using uncalibrated zone placement; review them in Anchor Calibration."
      : null,
    unsafe,
  };
}