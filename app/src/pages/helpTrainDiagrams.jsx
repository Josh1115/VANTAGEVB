import { SURFACE, SURFACE2, BORDER, TXT, TXT3, TXT4, TXT5, PRIMARY, GREEN, RED } from './helpTheme';

// Drawings of the Insights tab (components/stats/TrainFactors.jsx), shared by the help guides.
export function DiagFocusBox() {
  return (
    <svg viewBox="0 0 320 78" className="w-full rounded-xl" style={{ background: SURFACE2 }}>
      <rect x="8" y="8" width="304" height="62" rx="9" fill="rgba(232,83,11,0.12)" stroke={PRIMARY} strokeWidth="1.5" />
      <text x="20" y="25" fill={PRIMARY} fontSize="8" fontWeight="900" letterSpacing="1.5">WORK ON THIS FIRST</text>
      <text x="20" y="43" fill={TXT} fontSize="14" fontWeight="900">Pass Rating</text>
      <text x="20" y="59" fill={TXT3} fontSize="9">You hit your mark (2.05 or better) in 2 of your last 5 matches.</text>
    </svg>
  );
}

export function DiagTrainCard() {
  const row = (y, label, rec, pct, color) => (
    <g>
      <text x="20" y={y} fill={TXT3} fontSize="9">{label}</text>
      <text x="78" y={y} fill={TXT} fontSize="11" fontWeight="900">{rec}</text>
      <rect x="116" y={y - 7} width="140" height="6" rx="3" fill={BORDER} />
      <rect x="116" y={y - 7} width={140 * pct / 100} height="6" rx="3" fill={color} />
      <text x="302" y={y} textAnchor="end" fill={TXT4} fontSize="8">won {pct}%</text>
    </g>
  );
  return (
    <svg viewBox="0 0 320 134" className="w-full rounded-xl" style={{ background: SURFACE2 }}>
      <rect x="8" y="8" width="304" height="118" rx="9" fill={SURFACE} />
      <text x="20" y="27" fill={TXT} fontSize="10" fontWeight="900">#1 PASS RATING</text>
      <rect x="250" y="16" width="52" height="15" rx="4" fill="rgba(52,211,153,0.1)" stroke={GREEN} strokeWidth="0.75" />
      <text x="276" y="26.5" textAnchor="middle" fill={GREEN} fontSize="7.5" fontWeight="800">BIG GAP</text>
      <text x="20" y="46" fill={TXT3} fontSize="9">Your mark: <tspan fill={TXT} fontWeight="900">2.05 or better</tspan></text>
      {row(64, 'Hit it', '20–1', 95, GREEN)}
      {row(80, 'Missed it', '8–6', 57, RED)}
      <text x="20" y="98" fill={TXT3} fontSize="9">Last 5 matches:</text>
      {[1, 0, 0, 1, 0].map((hit, i) => (
        <text key={i} x={96 + i * 14} y="98" fill={hit ? GREEN : RED} fontSize="10" fontWeight="900">{hit ? '✓' : '✗'}</text>
      ))}
      <text x="20" y="115" fill={TXT5} fontSize="8.5">Wins avg <tspan fill={GREEN} fontWeight="800">2.14</tspan> · Losses avg <tspan fill={RED} fontWeight="800">1.88</tspan></text>
    </svg>
  );
}
