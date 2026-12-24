// Traqbus drawn as three plates in an isometric line drawing: the bus at the bottom, Traqbus in
// the middle, the people waiting at the top. Motion.tsx pulls the plates apart on scroll.
const S = 26;
type V = [number, number, number];
const P = ([x, y, z]: V) => `${((x - z) * 0.866 * S).toFixed(1)},${((x + z) * 0.5 * S - y * S).toFixed(1)}`;
const poly = (pts: V[], cls?: string) => <polygon points={pts.map(P).join(' ')} className={cls} />;

// A box from its near-bottom-left corner: only the three faces the viewer sees.
function Box({ at: [x, y, z], size: [w, h, d], cls }: { at: V; size: V; cls?: string }) {
  const X = x + w, Y = y + h, Z = z + d;
  return <g className={cls}>
    {poly([[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]], 'top')}
    {poly([[X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z]], 'side')}
    {poly([[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], 'front')}
  </g>;
}
const line = (a: V, b: V, cls?: string) => <line x1={P(a).split(',')[0]} y1={P(a).split(',')[1]} x2={P(b).split(',')[0]} y2={P(b).split(',')[1]} className={cls} />;
const dot = (v: V, r: number, cls?: string) => { const [cx, cy] = P(v).split(','); return <circle cx={cx} cy={cy} r={r} className={cls} />; };

const PLATE: V = [10, 0.4, 10];
const LIFT = [14, 7, 0]; // top plate first, as the labels read; drawn bottom up so the higher plate covers

export function Stack({ labels }: { labels: { name: string; note: string }[] }) {
  const T = 0.4;
  return (
    <div className="stack-fig">
      <svg viewBox="-240 -480 480 760" className="stack-svg" aria-hidden="true">
        {/* the bus */}
        <g className="layer" data-l="2">
          <Box at={[0, 0, 0]} size={PLATE} cls="plate" />
          {poly([[0, T, 3.9], [10, T, 3.9], [10, T, 6.3], [0, T, 6.3]], 'road')}
          {[0.6, 2.6, 4.6, 6.6, 8.6].map(x => line([x, T, 5.1], [x + 1, T, 5.1], 'dash'))}
          <Box at={[1.4, T + 0.2, 4.3]} size={[6.2, 1.9, 1.6]} cls="bus" />
          {[0, 1, 2, 3, 4].map(i => poly([[2.0 + i * 1.1, T + 1.3, 5.9], [2.8 + i * 1.1, T + 1.3, 5.9], [2.8 + i * 1.1, T + 1.9, 5.9], [2.0 + i * 1.1, T + 1.9, 5.9]], 'win'))}
          {line([1.4, T + 1.05, 5.9], [7.6, T + 1.05, 5.9], 'stripe')}
          {dot([2.6, T + 0.25, 5.9], 6, 'wheel')}{dot([6.4, T + 0.25, 5.9], 6, 'wheel')}
          <Box at={[7.6, T, 1.2]} size={[1.1, 0.5, 0.8]} />
          {line([8.5, T + 0.5, 1.5], [8.6, T + 1.9, 1.5])}
          {dot([8.6, T + 1.95, 1.5], 2.5, 'ring')}
          <Box at={[3.2, T, 1.4]} size={[0.8, 1.5, 0.12]} cls="screen" />
        </g>
        {/* Traqbus */}
        <g transform={`translate(0 ${-LIFT[1] * S})`}><g className="layer" data-l="1">
          <Box at={[0, 0, 0]} size={PLATE} cls="plate dark" />
          {[2, 4, 6, 8].map(k => <g key={k}>{line([k, T, 0], [k, T, 10], 'grid')}{line([0, T, k], [10, T, k], 'grid')}</g>)}
          <polyline pathLength={1} points={([[1, T, 8.6], [3.4, T, 8.6], [3.4, T, 5], [6.6, T, 5], [6.6, T, 1.4], [9, T, 1.4]] as V[]).map(P).join(' ')} className="route" />
          {([[1, T, 8.6], [3.4, T, 5], [6.6, T, 5], [9, T, 1.4]] as V[]).map((v, i) => <g key={i}>{dot(v, 5, 'stop')}</g>)}
        </g></g>
        {/* people */}
        <g transform={`translate(0 ${-LIFT[0] * S})`}><g className="layer" data-l="0">
          <Box at={[0, 0, 0]} size={PLATE} cls="plate" />
          <Box at={[1.2, T, 2]} size={[4.2, 0.25, 1.4]} />
          <Box at={[2.9, T + 0.25, 2.6]} size={[0.6, 1.1, 0.3]} />
          <Box at={[1.2, T + 1.3, 2.7]} size={[4.2, 2.6, 0.18]} cls="screen" />
          {[0, 1, 2].map(i => line([1.6 + i * 0.1, T + 3.4 - i * 0.6, 2.88], [4.9, T + 3.4 - i * 0.6, 2.88], 'thin'))}
          <Box at={[6.6, T, 6]} size={[0.9, 1.7, 0.14]} cls="screen" />
          <Box at={[8.1, T, 4.4]} size={[0.9, 1.7, 0.14]} cls="screen" />
          {dot([7.05, T + 1.35, 6.14], 3, 'ring')}
          {dot([8.55, T + 1.35, 4.54], 3, 'ring')}
        </g></g>
      </svg>
      <ol className="stack-labels">
        {labels.map(l => <li key={l.name} data-rise><span className="stack-name">{l.name}</span><span className="stack-note">{l.note}</span></li>)}
      </ol>
    </div>
  );
}
