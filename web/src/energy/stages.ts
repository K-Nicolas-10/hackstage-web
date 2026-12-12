export const stages = [
  { name: 'Main Stage', x: 24, y: 74, artist: 'Playboi Carti', previous: 'Don Toliver', base: 84 },
  { name: 'Horizon', x: 52, y: 81, artist: 'Yeat', previous: 'Tyla', base: 70 },
  { name: 'Club East', x: 78, y: 72, artist: 'Killa Fonic', previous: 'Quavo', base: 60 },
  { name: 'North Stage', x: 27, y: 20, artist: 'Puya', previous: 'Ian', base: 42 },
  { name: 'Sunrise', x: 80, y: 26, artist: 'Deliric', previous: 'YNY Sebi', base: 54 },
]

export function stageMetrics(i: number, t: number) {
  const offset = i * 3.1
  const score = Math.min(
    100,
    Math.round(
      stages[i].base +
        11 * Math.sin(t / 7 + offset) +
        6 * Math.cos(t / 3 + i) +
        2 * Math.sin(t * 4 + i),
    ),
  )
  const retained = Math.round(100 - Math.min(1, t / 60) * (17 + i * 4))
  return { score, retained }
}
