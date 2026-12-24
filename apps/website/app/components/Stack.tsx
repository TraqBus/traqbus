// Traqbus as three rendered plates, from the same model world as the rest of the site: the people
// waiting at the top, Traqbus in the middle, the bus at the bottom. Motion.tsx opens the pile on
// scroll and tilts it with the pointer; pointing at a plate or its label lifts it and quiets the rest.
const PLATES = ['plate-people', 'plate-core', 'plate-bus'];

export function Stack({ labels }: { labels: { name: string; note: string }[] }) {
  return (
    <div className="stack-fig">
      <div className="stack-art" aria-hidden="true">
        <div className="stack-tilt">
          {/* bottom plate first, so each higher plate covers the one under it */}
          {[2, 1, 0].map(l => <div key={l} className="layer" data-l={l}><img src={`/art/${PLATES[l]}.webp`} width={1017} height={663} alt="" loading="lazy" /></div>)}
        </div>
      </div>
      <ol className="stack-labels">
        {labels.map((l, i) => <li key={l.name} data-l={i} data-rise><span className="stack-n">0{i + 1}</span><span className="stack-name">{l.name}</span><span className="stack-note">{l.note}</span></li>)}
      </ol>
    </div>
  );
}
