/** Lines over time, drawn as wide as there is room, with the value under the pointer in words above. */
import { useState, type ReactNode } from "react";

export interface Series {
  readonly name: string;
  readonly color: string;
  readonly values: readonly number[];
}

/** Round steps for the axis: at most four lines, zero always among them. */
export function ticks(low: number, high: number): number[] {
  const from = Math.min(0, low);
  const to = Math.max(0, high);
  const raw = Math.max(1, (to - from) / 3);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((n) => n * power >= raw) ?? 10) * power;
  const out: number[] = [];
  for (let v = Math.floor(from / step) * step; v < to + step; v += step) out.push(v);
  // Nothing but zeros still needs a scale to stand on.
  if (out.length < 2) out.push(step);
  return out;
}

export function Lines({
  series,
  labelAt,
  format,
  axis,
  height = 160,
  label,
  marks = [],
  from,
  bare,
}: {
  readonly series: readonly Series[];
  /** What a point stands for, such as a day. */
  readonly labelAt: (index: number) => string;
  readonly format: (value: number) => string;
  readonly axis: (value: number) => string;
  readonly height?: number;
  /** Says what the picture shows, for screen readers. */
  readonly label: string;
  /** Thin upright lines, such as the start of each month. */
  readonly marks?: readonly number[];
  /** From here on the values are expected, not booked: the line is dashed. */
  readonly from?: number;
  /** Its scale stands on the lines instead of beside them. */
  readonly bare?: boolean;
}) {
  const [at, setAt] = useState<number>();
  const count = Math.max(...series.map((s) => s.values.length));
  const all = series.flatMap((s) => s.values);
  const steps = ticks(Math.min(...all), Math.max(...all));
  const low = steps[0] ?? 0;
  const high = steps.at(-1) ?? 1;
  const x = (i: number) => (count > 1 ? (i / (count - 1)) * 1000 : 500);
  const y = (v: number) => height - ((v - low) / (high - low)) * height;
  const path = (values: readonly number[], start: number, end: number) =>
    values
      .slice(start, end + 1)
      .map((v, i) => `${i === 0 ? "M" : "L"}${x(i + start).toFixed(1)} ${y(v).toFixed(1)}`)
      .join("");
  const split = from ?? count - 1;
  const shown = at ?? null;
  const readout: ReactNode =
    shown === null ? null : (
      <>
        {labelAt(shown)}: {/* A line may end before the others do. */}
        {series
          .filter((s) => shown < s.values.length)
          .map((s, i) => (
            <span key={s.name}>
              {i > 0 && " · "}
              {series.length > 1 && `${s.name} `}
              <strong>{format(s.values[shown] ?? 0)}</strong>
            </span>
          ))}
      </>
    );
  return (
    <figure className={bare ? "book-chart book-chart--bare" : "book-chart"}>
      <figcaption className="book-chart__top">
        {readout ??
          (series.length > 1 ? <Legend items={series} /> : <span>{series[0]?.name}</span>)}
      </figcaption>
      <div className="book-chart__plot" style={{ height }}>
        <Axis steps={steps} format={axis} />
        <svg
          viewBox={`0 0 1000 ${height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={label}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const i = Math.round(((e.clientX - box.left) / box.width) * (count - 1));
            setAt(Math.min(count - 1, Math.max(0, i)));
          }}
          onPointerLeave={() => setAt(undefined)}
        >
          {steps.map((v) => (
            <line
              key={v}
              className={v === 0 ? "book-chart__zero" : "book-chart__grid"}
              x1="0"
              x2="1000"
              y1={y(v)}
              y2={y(v)}
            />
          ))}
          {marks.map((i) => (
            <line key={i} className="book-chart__grid" x1={x(i)} x2={x(i)} y1="0" y2={height} />
          ))}
          {series.map((s) => (
            <g key={s.name} stroke={s.color} className="book-chart__line">
              <path d={path(s.values, 0, split)} />
              {split < count - 1 && (
                <path d={path(s.values, split, count - 1)} strokeDasharray="5 4" />
              )}
            </g>
          ))}
          {shown !== null && (
            <line className="book-chart__at" x1={x(shown)} x2={x(shown)} y1="0" y2={height} />
          )}
        </svg>
      </div>
    </figure>
  );
}

const Axis = ({
  steps,
  format,
}: {
  readonly steps: readonly number[];
  readonly format: (value: number) => string;
}) => (
  <div className="book-chart__axis" aria-hidden="true">
    {[...steps].reverse().map((v) => (
      <span key={v}>{format(v)}</span>
    ))}
  </div>
);

export const Legend = ({
  items,
}: {
  readonly items: readonly {
    readonly name: string;
    readonly color?: string;
    readonly className?: string;
  }[];
}) => (
  <ul className="book-legend">
    {items.map((s) => (
      <li key={s.name}>
        <span
          className={`book-legend__key ${s.className ?? ""}`}
          style={s.color ? { background: s.color } : undefined}
        />
        {s.name}
      </li>
    ))}
  </ul>
);

export const COLORS = [
  "var(--book-in)",
  "var(--book-2)",
  "var(--book-3)",
  "var(--book-4)",
] as const;
