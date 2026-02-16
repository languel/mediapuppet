export class StageViewport {
  constructor() {
    this.offsetX = 0;
    this.offsetY = 0;
    this.zoom = 1;
    this.minZoom = 0.25;
    this.maxZoom = 5;
  }

  worldToScreen(point) {
    return {
      x: point.x * this.zoom + this.offsetX,
      y: point.y * this.zoom + this.offsetY,
    };
  }

  screenToWorld(point) {
    return {
      x: (point.x - this.offsetX) / this.zoom,
      y: (point.y - this.offsetY) / this.zoom,
    };
  }

  zoomAt(screenX, screenY, wheelDeltaY) {
    const factor = wheelDeltaY > 0 ? 0.92 : 1.08;
    const before = this.screenToWorld({ x: screenX, y: screenY });
    this.zoom = clamp(this.zoom * factor, this.minZoom, this.maxZoom);
    const after = this.worldToScreen(before);
    this.offsetX += screenX - after.x;
    this.offsetY += screenY - after.y;
  }

  panBy(deltaX, deltaY) {
    this.offsetX += deltaX;
    this.offsetY += deltaY;
  }

  drawGrid(ctx, width, height) {
    const majorSpacing = 180;
    const minorSpacing = 36;

    ctx.save();
    ctx.clearRect(0, 0, width, height);

    const worldTopLeft = this.screenToWorld({ x: 0, y: 0 });
    const worldBottomRight = this.screenToWorld({ x: width, y: height });

    drawGridLayer(
      ctx,
      this,
      worldTopLeft,
      worldBottomRight,
      minorSpacing,
      "rgba(90, 100, 110, 0.10)",
      1
    );
    drawGridLayer(
      ctx,
      this,
      worldTopLeft,
      worldBottomRight,
      majorSpacing,
      "rgba(90, 100, 110, 0.20)",
      1.2
    );

    const screenCenter = this.worldToScreen({ x: 0, y: 0 });
    ctx.strokeStyle = "rgba(36, 125, 107, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(screenCenter.x, 0);
    ctx.lineTo(screenCenter.x, height);
    ctx.moveTo(0, screenCenter.y);
    ctx.lineTo(width, screenCenter.y);
    ctx.stroke();

    ctx.restore();
  }
}

function drawGridLayer(ctx, viewport, topLeft, bottomRight, spacing, stroke, width) {
  const startX = Math.floor(topLeft.x / spacing) * spacing;
  const endX = Math.ceil(bottomRight.x / spacing) * spacing;
  const startY = Math.floor(topLeft.y / spacing) * spacing;
  const endY = Math.ceil(bottomRight.y / spacing) * spacing;

  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.beginPath();

  for (let x = startX; x <= endX; x += spacing) {
    const p0 = viewport.worldToScreen({ x, y: topLeft.y });
    const p1 = viewport.worldToScreen({ x, y: bottomRight.y });
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }

  for (let y = startY; y <= endY; y += spacing) {
    const p0 = viewport.worldToScreen({ x: topLeft.x, y });
    const p1 = viewport.worldToScreen({ x: bottomRight.x, y });
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }

  ctx.stroke();
}

export function polygonBounds(points) {
  if (!points?.length) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

export function localToWorld(part, localPoint) {
  const rotation = part.transform.rotation ?? 0;
  const scaleX = part.transform.scaleX ?? 1;
  const scaleY = part.transform.scaleY ?? 1;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const x = localPoint.x * scaleX;
  const y = localPoint.y * scaleY;
  return {
    x: part.transform.x + x * cos - y * sin,
    y: part.transform.y + x * sin + y * cos,
  };
}

export function worldToLocal(part, worldPoint) {
  const rotation = part.transform.rotation ?? 0;
  const scaleX = part.transform.scaleX || 1;
  const scaleY = part.transform.scaleY || 1;
  const dx = worldPoint.x - part.transform.x;
  const dy = worldPoint.y - part.transform.y;
  const cos = Math.cos(-rotation);
  const sin = Math.sin(-rotation);
  return {
    x: (dx * cos - dy * sin) / scaleX,
    y: (dx * sin + dy * cos) / scaleY,
  };
}

export function getPartWorldPoints(part) {
  return part.shape.points.map((point) => localToWorld(part, point));
}

export function getPartWorldBounds(part) {
  return polygonBounds(getPartWorldPoints(part));
}

export function hitTestPart(part, worldPoint, options = {}) {
  if (!Array.isArray(part.shape.points) || part.shape.points.length < 2) {
    return false;
  }

  if (part.shape.type === "polygon") {
    const localPoint = worldToLocal(part, worldPoint);
    return pointInPolygon(localPoint, part.shape.points);
  }

  if (part.shape.type === "polyline") {
    const localPoint = worldToLocal(part, worldPoint);
    const tolerance = options.polylineTolerance ?? 8;
    return pointNearPolyline(localPoint, part.shape.points, tolerance);
  }

  return false;
}

export function pointInPolygon(point, polygonPoints) {
  let inside = false;
  for (let i = 0, j = polygonPoints.length - 1; i < polygonPoints.length; j = i++) {
    const xi = polygonPoints[i].x;
    const yi = polygonPoints[i].y;
    const xj = polygonPoints[j].x;
    const yj = polygonPoints[j].y;

    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointNearPolyline(point, polylinePoints, tolerance) {
  if (polylinePoints.length < 2) return false;
  const toleranceSquared = tolerance * tolerance;

  for (let i = 0; i < polylinePoints.length - 1; i += 1) {
    const distanceSquared = pointToSegmentDistanceSquared(
      point,
      polylinePoints[i],
      polylinePoints[i + 1]
    );
    if (distanceSquared <= toleranceSquared) return true;
  }
  return false;
}

export function distancePointToPolyline(point, polylinePoints) {
  if (polylinePoints.length < 2) return Number.POSITIVE_INFINITY;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polylinePoints.length - 1; i += 1) {
    best = Math.min(
      best,
      Math.sqrt(
        pointToSegmentDistanceSquared(point, polylinePoints[i], polylinePoints[i + 1])
      )
    );
  }
  return best;
}

export function nearestAnchor(part, worldPoint) {
  let best = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const anchor of part.anchors ?? []) {
    const anchorWorld = localToWorld(part, anchor);
    const distance = Math.hypot(anchorWorld.x - worldPoint.x, anchorWorld.y - worldPoint.y);
    if (distance < bestDistance) {
      best = anchor;
      bestDistance = distance;
    }
  }
  return { anchor: best, distance: bestDistance };
}

function pointToSegmentDistanceSquared(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) {
    const px = point.x - start.x;
    const py = point.y - start.y;
    return px * px + py * py;
  }

  const t = clamp(
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy),
    0,
    1
  );
  const projX = start.x + t * dx;
  const projY = start.y + t * dy;
  const deltaX = point.x - projX;
  const deltaY = point.y - projY;
  return deltaX * deltaX + deltaY * deltaY;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
