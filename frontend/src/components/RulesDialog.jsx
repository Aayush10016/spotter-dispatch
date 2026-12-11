import React, {useEffect, useRef} from 'react';
import {labels} from '../format';

export default function RulesDialog({onClose}) {
  const dialogRef=useRef();
  useEffect(() => {
    const dialog=dialogRef.current;dialog.showModal();
    return () => dialog.close();
  },[]);
  return <dialog ref={dialogRef} className="modal rules-dialog" aria-labelledby="rules-title" onCancel={e => {e.preventDefault();onClose();}} onClick={e => {if(e.target === e.currentTarget)onClose();}}>
    <div><button className="modal-close" autoFocus onClick={onClose}>Close</button>
<h2 id="rules-title">Risk rules</h2><p>The highest weather category determines checkpoint risk.</p><div className="table-scroll"><table><thead><tr><th>Condition</th>{labels.map(l => <th key={l}>{l}</th>)}</tr></thead><tbody><tr><th>Wind mph</th><td>&lt;25</td><td>25–&lt;35</td><td>35–&lt;45</td><td>45–&lt;55</td><td>≥55</td></tr><tr><th>Rain in/hr</th><td>&lt;0.10</td><td>0.10–&lt;0.25</td><td>0.25–&lt;0.50</td><td>0.50–1.00</td><td>&gt;1.00</td></tr><tr><th>Snow in/hr</th><td>&lt;0.5</td><td>0.5–&lt;1.0</td><td>1.0–&lt;2.0</td><td>2.0–3.0</td><td>&gt;3.0</td></tr></tbody></table></div><p>Wind ≥45 mph with load &gt;30,000 lb: No Travel. Wind ≥35 mph with load &gt;40,000 lb: at least Severe.</p><p>Routes with any No Travel or unknown exposure are excluded. Eligible routes rank by Severe miles, High miles, average risk, then travel time.</p><p>Shared rain/snow boundaries use the higher category. Segment exposure uses midpoint (Voronoi) ownership around each checkpoint so route miles sum cleanly without double-counting. Route ETAs exclude stops and traffic. Heatmap is a load-aware corridor weather field, not radar.</p>
    </div></dialog>;
}
