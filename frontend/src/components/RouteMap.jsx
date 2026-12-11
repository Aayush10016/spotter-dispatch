import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, Polyline, CircleMarker, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { riskColor, riskTextColor, blendMetricColor, duration, voronoiSegments, dateTime, metricLevel } from '../format';

function MapFit({ data, fitSignal }) {
  const map = useMap();
  useEffect(() => {
    if (data?.routes?.length) {
      map.fitBounds(
        L.latLngBounds(data.routes.flatMap(r => r.geometry.coordinates.map(([lon, lat]) => [lat, lon]))),
        { padding: [48, 48], maxZoom: 10 }
      );
    }
  }, [data, fitSignal, map]);
  return null;
}

function RouteSwitchCleanup({ selected, data, markerRefs }) {
  const map = useMap();
  useEffect(() => {
    markerRefs.current = {};
    map.closePopup();
    map.eachLayer(layer => {
      if (typeof layer.closePopup === 'function') layer.closePopup();
    });
  }, [selected, data, map, markerRefs]);
  return null;
}

function ResizeWatcher() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    if (!container || typeof ResizeObserver === 'undefined') return;
    let raf;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        map.invalidateSize({ animate: false, pan: false });
      });
    });
    ro.observe(container);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [map]);
  return null;
}

function ZoomWatcher({ onZoom }) {
  const map = useMapEvents({
    zoomend: () => onZoom(map.getZoom()),
  });
  useEffect(() => {
    onZoom(map.getZoom());
  }, [map, onZoom]);
  return null;
}

function FocusCheckpoint({ route, activeCheckpoint, markerRefs }) {
  const map = useMap();
  useEffect(() => {
    if (!route || activeCheckpoint == null || activeCheckpoint.fromMap) return;
    const cp = route.checkpoints[activeCheckpoint.index];
    if (!cp) return;
    const targetZoom = Math.max(map.getZoom(), 7);
    map.setView([cp.lat, cp.lon], targetZoom, { animate: true });
    const marker = markerRefs.current[activeCheckpoint.index];
    if (!marker) return;
    const timer = setTimeout(() => marker.openPopup(), 220);
    return () => clearTimeout(timer);
  }, [route, activeCheckpoint, map, markerRefs]);
  return null;
}

function closestOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0) return { t: 0, distSq: (px - ax) ** 2 + (py - ay) ** 2 };
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { t, distSq: (px - cx) ** 2 + (py - cy) ** 2 };
}

function CorridorProbeWatcher({ points, hour, visible, metric, onProbe }) {
  const map = useMapEvents({
    mousemove(e) {
      if (!visible || !points?.length) {
        onProbe(null);
        return;
      }
      const cursor = e.containerPoint;
      const spines = new Map();
      let bestSample = null;
      let bestDistSq = 54 * 54;

      for (const p of points) {
        const pt = map.latLngToContainerPoint([p.lat, p.lon]);
        const dSq = (pt.x - cursor.x) ** 2 + (pt.y - cursor.y) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSample = { a: p, b: p, t: 0 };
        }
        if (p.offset === 0) {
          const key = p.route_id ?? 0;
          if (!spines.has(key)) spines.set(key, []);
          spines.get(key).push({ p, pt });
        }
      }

      for (const spine of spines.values()) {
        for (let i = 0; i < spine.length - 1; i++) {
          const { p: a, pt: ap } = spine[i];
          const { p: b, pt: bp } = spine[i + 1];
          const hit = closestOnSegment(cursor.x, cursor.y, ap.x, ap.y, bp.x, bp.y);
          if (hit.distSq < bestDistSq) {
            bestDistSq = hit.distSq;
            bestSample = { a, b, t: hit.t };
          }
        }
      }

      if (!bestSample) {
        onProbe(null);
        return;
      }
      const h = Math.max(0, Math.min(48, Math.round(hour)));
      const { a, b, t } = bestSample;
      const interp = (arrA, arrB) => {
        const va = arrA?.[h];
        const vb = arrB?.[h];
        if (va == null && vb == null) return null;
        if (va == null) return vb;
        if (vb == null) return va;
        return va + (vb - va) * t;
      };
      const primary = t < 0.5 ? a : b;
      const level = metricLevel(metric, primary, h);
      onProbe({
        level,
        riskLevel: primary.levels?.[h] ?? null,
        wind: interp(a.winds, b.winds),
        rain: interp(a.rains, b.rains),
        snow: interp(a.snows, b.snows),
        mile: a.mile + (b.mile - a.mile) * t,
      });
    },
    mouseout() {
      onProbe(null);
    },
  });
  return null;
}

function Corridor({ points, hour, visible, metric }) {
  const map = useMap();
  const layerRef = useRef();
  const stateRef = useRef();
  const displayHour = useRef(hour);
  stateRef.current = { points, hour, visible, metric };

  useEffect(() => {
    const HeatLayer = L.Layer.extend({
      onAdd(m) {
        this.canvas = L.DomUtil.create('canvas', 'corridor-canvas');
        this.canvas.style.pointerEvents = 'none';
        m.getPanes().overlayPane.appendChild(this.canvas);
        this.redraw = animatedHour => {
          const { points: pts, hour: targetHour, visible: isVisible, metric: activeMetric } = stateRef.current;
          const frame = typeof animatedHour === 'number' ? animatedHour : targetHour;
          const size = m.getSize();
          const ratio = window.devicePixelRatio || 1;
          const c = this.canvas;
          c.width = size.x * ratio;
          c.height = size.y * ratio;
          c.style.width = `${size.x}px`;
          c.style.height = `${size.y}px`;
          L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
          const ctx = c.getContext('2d');
          ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
          ctx.clearRect(0, 0, size.x, size.y);
          if (!isVisible || !pts?.length) return;

          // Group all points by (route_id, offset) sorted monotonically by mile so
          // both center spines and lateral corridors render as smooth, continuous ribbons.
          const lanes = new Map();
          for (const p of pts) {
            const pt = m.latLngToContainerPoint([p.lat, p.lon]);
            const r = Math.max(18, Math.min(70, Math.abs(m.latLngToContainerPoint([p.lat + 0.16, p.lon]).y - pt.y)));
            const color = blendMetricColor(activeMetric, p, frame);
            const laneKey = `${p.route_id ?? 0}:${p.offset ?? 0}`;
            if (!lanes.has(laneKey)) lanes.set(laneKey, []);
            lanes.get(laneKey).push({ p, x: pt.x, y: pt.y, r, color, offset: p.offset ?? 0 });
          }

          if (!this.buffer) this.buffer = document.createElement('canvas');
          const buf = this.buffer;
          if (buf.width !== c.width || buf.height !== c.height) {
            buf.width = c.width;
            buf.height = c.height;
          }
          const bctx = buf.getContext('2d');
          bctx.setTransform(ratio, 0, 0, ratio, 0, 0);
          bctx.clearRect(0, 0, size.x, size.y);
          bctx.lineCap = 'round';
          bctx.lineJoin = 'round';

          for (const lane of lanes.values()) {
            lane.sort((a, b) => (a.p.mile ?? 0) - (b.p.mile ?? 0));
            const isSpine = lane[0]?.offset === 0;
            if (lane.length === 1) {
              const item = lane[0];
              bctx.fillStyle = item.color;
              bctx.beginPath();
              bctx.arc(item.x, item.y, item.r * 0.65, 0, Math.PI * 2);
              bctx.fill();
              continue;
            }
            for (let i = 0; i < lane.length - 1; i++) {
              const a = lane[i], b = lane[i + 1];
              const pad = Math.max(a.r, b.r);
              if (
                Math.max(a.x, b.x) + pad < 0 ||
                Math.max(a.y, b.y) + pad < 0 ||
                Math.min(a.x, b.x) - pad > size.x ||
                Math.min(a.y, b.y) - pad > size.y
              ) continue;
              const grad = bctx.createLinearGradient(a.x, a.y, b.x, b.y);
              grad.addColorStop(0, a.color);
              grad.addColorStop(1, b.color);
              bctx.strokeStyle = grad;
              const baseWidth = Math.max(20, (a.r + b.r) * 0.65);
              bctx.lineWidth = isSpine ? baseWidth : baseWidth * 0.8;
              bctx.beginPath();
              bctx.moveTo(a.x, a.y);
              bctx.lineTo(b.x, b.y);
              bctx.stroke();
            }
          }

          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalAlpha = 0.32;
          ctx.filter = 'blur(12px)';
          ctx.drawImage(buf, 0, 0);
          ctx.restore();
        };
        m.on('moveend zoomend resize', this.redraw);
        this.redraw();
      },
      onRemove(m) {
        m.off('moveend zoomend resize', this.redraw);
        this.canvas.remove();
      },
    });
    const layer = new HeatLayer();
    layer.addTo(map);
    layerRef.current = layer;
    return () => { map.removeLayer(layer); };
  }, [map]);

  useEffect(() => {
    const from = displayHour.current;
    const start = performance.now();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let animation;
    function draw(now) {
      const progress = reduce ? 1 : Math.min(1, (now - start) / 140);
      displayHour.current = from + (hour - from) * progress;
      layerRef.current?.redraw(displayHour.current);
      if (progress < 1) animation = requestAnimationFrame(draw);
    }
    animation = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animation);
  }, [points, hour, visible, metric]);

  return null;
}

export default function RouteMap({
  data,
  selected,
  setSelected,
  hour,
  heat,
  metric,
  theme,
  fitSignal,
  activeCheckpoint,
  onSelectCheckpoint,
  onProbe,
}) {
  const [zoom, setZoom] = useState(6);
  const markerRefs = useRef({});
  const route = data?.routes.find(r => r.id === selected);
  const segments = useMemo(() => (route ? voronoiSegments(route) : []), [route]);

  const orderedCheckpoints = useMemo(() => {
    if (!route) return [];
    const total = route.checkpoints.length;
    const indexed = route.checkpoints.map((cp, index) => ({
      cp,
      index,
      priority:
        index === 0 || index === total - 1
          ? 3
          : cp.risk.level == null || cp.risk.level >= 2
          ? 2
          : cp.risk.level === 1
          ? 1
          : 0,
    }));
    // Render Low checkpoints underneath Moderate/High/Severe/Terminals so escalated points remain easy to click.
    return indexed.sort((a, b) => a.priority - b.priority || a.index - b.index);
  }, [route]);

  const isDark = theme === 'dark';
  const tileBase = isDark ? 'World_Dark_Gray_Base' : 'World_Light_Gray_Base';
  const tileRef = isDark ? 'World_Dark_Gray_Reference' : 'World_Light_Gray_Reference';

  const cpStyle = (cp, i, total) => {
    const isTerminal = i === 0 || i === total - 1;
    const lvl = cp.risk.level;
    const escalated = lvl == null || lvl >= 1;
    const isSelected = activeCheckpoint?.index === i;

    let radius;
    if (isTerminal) radius = zoom <= 6 ? 6 : 7.5;
    else if (escalated) radius = zoom <= 5 ? 4.5 : zoom <= 7 ? 5.5 : 6.5;
    else radius = zoom <= 6 ? 2.2 : zoom <= 8 ? 3 : 4;

    return {
      radius: isSelected ? radius + 3 : radius,
      color: isSelected ? (isDark ? '#e6edf3' : '#152530') : isDark ? '#0e161e' : 'white',
      weight: isSelected ? 3 : escalated || isTerminal ? 2 : zoom <= 6 ? 0.6 : 1.2,
      fillColor: riskColor(lvl),
      fillOpacity: escalated || isTerminal || zoom >= 7 ? 1 : 0.9,
    };
  };

  return (
    <MapContainer center={[40.8, -88]} zoom={6} zoomControl={true} preferCanvas={true} className="map" aria-label="Interactive route and weather map">
      <TileLayer
        key={`base-${theme}`}
        attribution="Esri, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS user community"
        url={`https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${tileBase}/MapServer/tile/{z}/{y}/{x}`}
        maxNativeZoom={16}
        maxZoom={18}
      />
      <TileLayer
        key={`ref-${theme}`}
        url={`https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${tileRef}/MapServer/tile/{z}/{y}/{x}`}
        maxNativeZoom={16}
        maxZoom={18}
      />
      <MapFit data={data} fitSignal={fitSignal} />
      <RouteSwitchCleanup selected={selected} data={data} markerRefs={markerRefs} />
      <ResizeWatcher />
      <ZoomWatcher onZoom={setZoom} />
      <FocusCheckpoint route={route} activeCheckpoint={activeCheckpoint} markerRefs={markerRefs} />
      <CorridorProbeWatcher points={data?.corridor} hour={hour} visible={heat} metric={metric} onProbe={onProbe} />
      <Corridor points={data?.corridor} hour={hour} visible={heat} metric={metric} />

      {data?.routes.filter(r => r.id !== selected).map(r => (
        <Polyline
          key={r.id}
          positions={r.geometry.coordinates.map(([lon, lat]) => [lat, lon])}
          pathOptions={{ color: isDark ? '#708499' : '#6b7d91', weight: 4.5, opacity: isDark ? 0.55 : 0.65 }}
          eventHandlers={{ click: () => setSelected(r.id) }}
        >
          <Tooltip sticky>
            {r.name} · {duration(r.duration_seconds)} · {Math.round(r.distance_miles).toLocaleString()} mi (click to inspect)
          </Tooltip>
        </Polyline>
      ))}

      {route && (
        <React.Fragment key={`active-route-${route.id}`}>
          <Polyline
            positions={route.geometry.coordinates.map(([lon, lat]) => [lat, lon])}
            pathOptions={{ color: isDark ? '#0e161e' : 'white', weight: 8.5, opacity: 0.92 }}
          />
          {segments.map((seg, i) => (
            <Polyline
              key={`${route.id}-seg-${i}`}
              positions={seg.positions}
              pathOptions={{
                color: riskColor(seg.level),
                weight: 5,
                dashArray: seg.level == null ? '5,7' : undefined,
              }}
            />
          ))}
          {orderedCheckpoints.map(({ cp: p, index: i }) => {
            const label = i === 0 ? 'Origin' : i === route.checkpoints.length - 1 ? 'Destination' : `Checkpoint ${i}`;
            const style = cpStyle(p, i, route.checkpoints.length);
            return (
              <CircleMarker
                key={`${route.id}-cp-${i}`}
                ref={el => { if (el) markerRefs.current[i] = el; }}
                center={[p.lat, p.lon]}
                radius={style.radius}
                pathOptions={{
                  color: style.color,
                  weight: style.weight,
                  fillColor: style.fillColor,
                  fillOpacity: style.fillOpacity,
                }}
                eventHandlers={{
                  click: () => onSelectCheckpoint?.({ index: i, fromMap: true }),
                }}
              >
                <Tooltip direction="top" offset={[0, -6]}>
                  <strong>{label}</strong> ({p.mile.toFixed(1)} mi) · <span style={{ color: riskTextColor(p.risk.level, theme), fontWeight: 700 }}>{p.risk.label}</span>
                  <br />
                  ETA {dateTime(p.eta)}
                  {p.weather ? ` · Wind ${p.weather.wind.toFixed(1)} mph` : ''}
                </Tooltip>
                <Popup autoPanPaddingTopLeft={[24, 190]} autoPanPaddingBottomRight={[24, 175]}>
                  <strong>{label} · {p.mile.toFixed(1)} mi</strong>
                  <p>ETA {dateTime(p.eta)}</p>
                  <b style={{ color: riskTextColor(p.risk.level, theme) }}>{p.risk.label}</b>
                  {p.weather ? (
                    <p>
                      Wind {p.weather.wind.toFixed(1)} mph<br />
                      Rain {p.weather.rain.toFixed(2)} in/hr<br />
                      Snow {p.weather.snow.toFixed(2)} in/hr
                    </p>
                  ) : (
                    <p>Forecast unavailable</p>
                  )}
                  <p>{p.risk.reasons.join('; ')}</p>
                  <small>Forecast hour ending {p.weather ? dateTime(p.weather.forecast_time) : 'unavailable'}</small>
                </Popup>
              </CircleMarker>
            );
          })}
        </React.Fragment>
      )}
    </MapContainer>
  );
}
