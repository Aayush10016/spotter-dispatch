import React, {useEffect, useRef} from 'react';
import L from 'leaflet';
import {MapContainer, TileLayer, Polyline, CircleMarker, Popup, useMap} from 'react-leaflet';
import {riskColor, blendRiskColor, duration, segmentPositions, dateTime} from '../format';

function MapFit({data}) {
  const map = useMap();
  useEffect(() => {
    if (data?.routes.length) map.fitBounds(L.latLngBounds(data.routes.flatMap(r => r.geometry.coordinates.map(([lon,lat]) => [lat,lon]))), {padding:[48,48],maxZoom:10});
  }, [data,map]);
  return null;
}

function Corridor({points, hour, visible}) {
  const map = useMap();
  const layerRef = useRef();
  const stateRef = useRef();
  const displayHour = useRef(hour);
  stateRef.current = {points,hour,visible};
  useEffect(() => {
    const HeatLayer = L.Layer.extend({
      onAdd(m) {
        this.canvas = L.DomUtil.create('canvas','corridor-canvas');
        this.canvas.style.pointerEvents = 'none';
        m.getPanes().overlayPane.appendChild(this.canvas);
        this.redraw = (animatedHour) => {
          const {points,hour,visible} = stateRef.current;
          const frame = typeof animatedHour === 'number' ? animatedHour : hour;
          const size = m.getSize(), ratio = window.devicePixelRatio || 1;
          const c = this.canvas; c.width = size.x*ratio; c.height=size.y*ratio; c.style.width=`${size.x}px`; c.style.height=`${size.y}px`;
          L.DomUtil.setPosition(c,m.containerPointToLayerPoint([0,0]));
          const ctx=c.getContext('2d');ctx.scale(ratio,ratio);
          if (!visible) return;
          for (const p of points || []) {
            const point=m.latLngToContainerPoint([p.lat,p.lon]);
            const radius=Math.max(16,Math.min(100,Math.abs(m.latLngToContainerPoint([p.lat+.16,p.lon]).y-point.y)));
            const gradient=ctx.createRadialGradient(point.x,point.y,0,point.x,point.y,radius);
            const color=blendRiskColor(p.levels[Math.floor(frame)],p.levels[Math.ceil(frame)],frame%1);
            gradient.addColorStop(0,`${color}65`); gradient.addColorStop(.5,`${color}38`);gradient.addColorStop(1,`${color}00`);
            ctx.fillStyle=gradient;ctx.fillRect(point.x-radius,point.y-radius,radius*2,radius*2);
          }
        };
        m.on('moveend zoomend resize',this.redraw);this.redraw();
      },
      onRemove(m) { m.off('moveend zoomend resize',this.redraw);this.canvas.remove(); }
    });
    const layer=new HeatLayer();layer.addTo(map);layerRef.current=layer;
    return () => {map.removeLayer(layer);};
  }, [map]);
  useEffect(() => {
    const from=displayHour.current, start=performance.now();
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let animation;
    function draw(now) {
      const progress=reduce ? 1 : Math.min(1,(now-start)/180);
      displayHour.current=from+(hour-from)*progress;
      layerRef.current?.redraw(displayHour.current);
      if(progress<1) animation=requestAnimationFrame(draw);
    }
    animation=requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animation);
  },[points,hour,visible]);
  return null;
}

export default function RouteMap({data,selected,setSelected,hour,heat}) {
  const route=data?.routes.find(r => r.id === selected);
  return <MapContainer center={[40.8,-88]} zoom={6} zoomControl={true} preferCanvas={true} className="map" aria-label="Interactive route and weather map">
    <TileLayer attribution='Esri, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS user community' url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}" maxNativeZoom={16} maxZoom={18}/>
    <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}" maxNativeZoom={16} maxZoom={18}/>
    <MapFit data={data}/><Corridor points={data?.corridor} hour={hour} visible={heat}/>
    {data?.routes.filter(r => r.id !== selected).map(r => <Polyline key={r.id} positions={r.geometry.coordinates.map(([lon,lat]) => [lat,lon])} pathOptions={{color:'#77889c',weight:4,opacity:.65}} eventHandlers={{click:() => setSelected(r.id)}}><Popup>{r.name} · {duration(r.duration_seconds)}</Popup></Polyline>)}
    {route && <>
      <Polyline positions={route.geometry.coordinates.map(([lon,lat]) => [lat,lon])} pathOptions={{color:'white',weight:9,opacity:.95}}/>
      {route.checkpoints.slice(0,-1).map((a,i) => {const b=route.checkpoints[i+1], level=a.risk.level == null || b.risk.level == null ? null : Math.max(a.risk.level,b.risk.level);return <Polyline key={i} positions={segmentPositions(route,a,b)} pathOptions={{color:riskColor(level),weight:5,dashArray:level == null ? '5,7' : undefined}}/>;})}
      {route.checkpoints.map((p,i) => <CircleMarker key={i} center={[p.lat,p.lon]} radius={i === 0 || i === route.checkpoints.length-1 ? 7 : 4} pathOptions={{color:'white',weight:2,fillColor:riskColor(p.risk.level),fillOpacity:1}}><Popup><strong>{i === 0 ? 'Origin' : i === route.checkpoints.length-1 ? 'Destination' : `Checkpoint ${i}`} · {p.mile.toFixed(1)} mi</strong><p>ETA {dateTime(p.eta)}</p><b style={{color:riskColor(p.risk.level)}}>{p.risk.label}</b>{p.weather ? <p>Wind {p.weather.wind.toFixed(1)} mph<br/>Rain {p.weather.rain.toFixed(2)} in/hr<br/>Snow {p.weather.snow.toFixed(2)} in/hr</p> : <p>Forecast unavailable</p>}<p>{p.risk.reasons.join('; ')}</p><small>Forecast hour ending {p.weather ? dateTime(p.weather.forecast_time) : 'unavailable'}</small></Popup></CircleMarker>)}
    </>}
  </MapContainer>;
}

