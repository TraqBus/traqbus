import { useId } from 'react';

// The postal kit, drawn as SVG in code: date postmarks, the registered-post label, the franking
// strip and PIN boxes. All decorative art is aria-hidden; links carry their own text.

export type Ink = 'post' | 'live' | 'warn' | 'wait' | 'idle';

// A round date postmark. Ink tells freshness: solid ring = live, broken ring = signal delayed,
// dotted ring = waiting, faded half strike = completed or stale, post = not a state (the demo stamp).
export function Postmark({ ring, mid, foot, ink = 'post', waves = true, className = '' }: { ring: string; mid: string; foot?: string; ink?: Ink; waves?: boolean; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  // The ring text runs 270 degrees round the top (about 188 units), leaving the bottom for the foot.
  const size = Math.max(6.5, Math.min(13, 172 / (ring.length * 0.7)));
  const midSize = Math.max(5, Math.min(15, 62 / (mid.length * 0.62)));
  return (
    <svg className={`postmark ink-${ink} ${className}`} viewBox={waves ? '0 0 230 120' : '0 0 120 120'} aria-hidden="true" data-stamp="">
      <defs>
        <path id={`t${id}`} d="M 31.7,88.3 A 40,40 0 1,1 88.3,88.3" />
        <path id={`b${id}`} d="M 14,60 a 46,46 0 0,0 92,0" />
        {ink === 'idle' && (
          <linearGradient id={`g${id}`} x1="0" x2="1" y1="0" y2="0.35">
            <stop offset="0" stopColor="#fff" stopOpacity="1" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
            <stop offset="0.62" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        )}
        {ink === 'idle' && <mask id={`m${id}`}><rect width="230" height="120" fill={`url(#g${id})`} /></mask>}
      </defs>
      <g className="pm-ink" mask={ink === 'idle' ? `url(#m${id})` : undefined}>
        <circle className="pm-outer" cx="60" cy="60" r="54" />
        <circle className="pm-inner" cx="60" cy="60" r="34" />
        <text className="pm-ring" fontSize={size}><textPath href={`#t${id}`} startOffset="50%" textAnchor="middle">{ring}</textPath></text>
        {foot && <text className="pm-ring" fontSize={8.5}><textPath href={`#b${id}`} startOffset="50%" textAnchor="middle">{foot}</textPath></text>}
        <line className="pm-bar" x1="30" x2="90" y1="49" y2="49" />
        <line className="pm-bar" x1="30" x2="90" y1="71" y2="71" />
        <text className="pm-mid" x="60" y="64.5" textAnchor="middle" fontSize={midSize}>{mid}</text>
        {waves && [0, 1, 2, 3, 4].map(k => (
          <path key={k} className="pm-wave" d={`M 120 ${36 + k * 12} q 13 -7 26 0 t 26 0 t 26 0 t 26 0`} />
        ))}
      </g>
    </svg>
  );
}

// Deterministic bar widths for a decorative barcode.
function bars(seed: string) {
  let h = 7;
  return Array.from({ length: 34 }, (_, i) => { h = (h * 31 + seed.charCodeAt(i % seed.length)) % 997; return 1 + (h % 3); });
}

// The registered-post label: the one primary action on the page, in vermilion.
export function RegLabel({ href, text, code, className = '' }: { href: string; text: string; code: string; className?: string }) {
  let x = 0;
  return (
    <a className={`reglabel ${className}`} href={href}>
      <span className="reg-r" aria-hidden="true">R</span>
      <span className="reg-body">
        <span className="reg-text">{text}</span>
        <svg className="reg-bars" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true">
          {bars(code).map((w, i) => { const r = i % 2 ? null : <rect key={i} x={x} width={w} height="14" />; x += w + 0.9; return r; })}
        </svg>
        <span className="reg-code" aria-hidden="true">{code}</span>
      </span>
    </a>
  );
}

// The language switch, printed as a franking strip.
export function Franking({ href, hrefLang, text, className = '' }: { href: string; hrefLang: string; text: string; className?: string }) {
  return (
    <a className={`franking ${className}`} href={href} hrefLang={hrefLang} lang={hrefLang}>
      <svg className="fr-waves" viewBox="0 0 44 24" aria-hidden="true">
        {[0, 1, 2, 3].map(k => <path key={k} d={`M 0 ${4 + k * 5.4} q 5.5 -3 11 0 t 11 0 t 11 0 t 11 0`} />)}
      </svg>
      <span className="fr-text">{text}</span>
    </a>
  );
}

// Six PIN boxes, as written on an Indian envelope.
export function Pin({ code, label }: { code: string; label: string }) {
  return (
    <span className="pin" aria-hidden="true">
      <span className="pin-label">{label}</span>
      {code.split('').map((d, i) => <span className="pin-box" key={i}>{d}</span>)}
    </span>
  );
}

// The Traqbus postage stamp: a bus drawn in line, inside a perforated stamp.
export function Stamp() {
  return (
    <svg className="stamp" viewBox="0 0 92 112" aria-hidden="true">
      <rect className="stamp-paper" x="2" y="2" width="88" height="108" />
      <rect className="stamp-frame" x="9" y="9" width="74" height="94" />
      <g className="stamp-bus">
        <path d="M18 66 v-26 q0 -8 8 -8 h40 q8 0 8 8 v26 z" />
        <path d="M24 40 h18 v12 h-18 z M48 40 h20 v12 h-20 z" />
        <path d="M18 58 h56" />
        <circle cx="30" cy="68" r="5" />
        <circle cx="62" cy="68" r="5" />
      </g>
      <path className="stamp-road" d="M14 76 h64" />
      <text className="stamp-text" x="46" y="93" textAnchor="middle">TRAQBUS</text>
    </svg>
  );
}

// Shared ink texture, defined once per page and referenced by every stamp.
export function InkDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <filter id="ink" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="3" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="1.4" xChannelSelector="R" yChannelSelector="G" result="d" />
        <feComponentTransfer in="n" result="speck"><feFuncA type="discrete" tableValues="1 1 1 1 0.35 1 1 1 1 1" /></feComponentTransfer>
        <feComposite in="d" in2="speck" operator="in" />
      </filter>
    </svg>
  );
}
