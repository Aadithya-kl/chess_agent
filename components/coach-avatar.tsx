/** The coach's name and face: Vega, a small art-deco sunburst with a star. Drawn for this app. */
export const COACH_NAME = 'Vega'

export function CoachAvatar({ size = 40 }: { size?: number }) {
  const rays = Array.from({ length: 9 }, (_, i) => -80 + i * 20)
  return <svg width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={`${COACH_NAME}, your coach`}>
    <circle cx="20" cy="20" r="19" fill="#164E4B" stroke="#F1E4C8" strokeWidth="1.2" />
    <circle cx="20" cy="20" r="16" fill="none" stroke="#E4B95A" strokeWidth=".6" />
    {rays.map(a => { const r = (a * Math.PI) / 180; return <line key={a} x1={20 + Math.sin(r) * 6} y1={27 - Math.cos(r) * 6} x2={20 + Math.sin(r) * 14} y2={27 - Math.cos(r) * 14} stroke="#E4B95A" strokeWidth="1.1" strokeLinecap="round" /> })}
    <path d="M20 21.5l1.4 2.9 3.2.4-2.3 2.2.6 3.2-2.9-1.5-2.9 1.5.6-3.2-2.3-2.2 3.2-.4z" fill="#E8735A" />
    <line x1="9" y1="31.5" x2="31" y2="31.5" stroke="#F1E4C8" strokeWidth=".8" />
  </svg>
}
