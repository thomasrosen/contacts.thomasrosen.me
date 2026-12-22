/** A small invented map: streets around a pin, always the same for the same name. */
export function DemoMap({ name }: { name: string }) {
  let seed = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100003, 7)
  const next = (from: number, to: number) => {
    seed = (seed * 1103 + 12345) % 100003
    return from + (seed / 100003) * (to - from)
  }
  const turn = next(-28, 28), across = [next(-34, -24), next(-6, 6), next(26, 36)], along = [next(-38, -28), next(-10, 2), next(20, 34)]
  return (
    <svg viewBox="-38 -38 76 76" preserveAspectRatio="xMidYMid slice" aria-hidden className="absolute inset-0 size-full bg-[#f3f1ec] dark:bg-[#2b2c30]">
      <g transform={`rotate(${turn}) scale(1.5)`}>
        <rect x={along[1] + 3} y={across[0] + 3} width={along[2] - along[1] - 6} height={across[1] - across[0] - 6} rx="2" className="fill-[#cfe6c0] dark:fill-[#34452f]" />
        {[along[0] + 4, along[0] + 13].map((x) => <rect key={x} x={x} y={across[1] + 4} width="7" height={across[2] - across[1] - 8} rx="1" className="fill-[#e4e0d8] dark:fill-[#3a3b40]" />)}
        <path d={`M-70 ${next(44, 52)} C -20 ${next(34, 44)} 20 ${next(50, 60)} 70 ${next(40, 50)}`} className="fill-none stroke-[#a9d3ea] stroke-9 dark:stroke-[#2d4a5c]" />
        {across.map((y, i) => <path key={y} d={`M-70 ${y} H70`} className="stroke-white dark:stroke-[#55565c]" strokeWidth={i === 1 ? 4 : 2.4} />)}
        {along.map((x, i) => <path key={x} d={`M${x} -70 V70`} className="stroke-white dark:stroke-[#55565c]" strokeWidth={i === 1 ? 3.4 : 2.2} />)}
      </g>
      <path d="M0 0c-4.6-5.2-6.6-8-6.6-11.2a6.6 6.6 0 0 1 13.2 0C6.6-8 4.6-5.2 0 0Z" fill="#FF2D2D" stroke="white" strokeWidth="1.2" transform="translate(0 4)" />
      <circle cy="-7.2" r="2.3" fill="white" />
    </svg>
  )
}
