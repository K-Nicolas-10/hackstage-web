export function EnergyWave({
  curve,
  color = '#bcfa55',
  className = 'shopWaveSvg',
}: {
  curve: number[]
  color?: string
  className?: string
}) {
  const count = curve.length || 1
  const step = 100 / count
  return (
    <svg className={className} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      {curve.map((v, i) => {
        const h = Math.max(3, (v / 100) * 28)
        return (
          <rect
            key={i}
            x={i * step + 0.4}
            y={30 - h}
            width={Math.max(1.2, step - 0.9)}
            height={h}
            rx={0.8}
            fill={color}
            fillOpacity={0.38 + (v / 100) * 0.62}
          />
        )
      })}
    </svg>
  )
}
