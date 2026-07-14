import type { CSSProperties } from "react";
import { cn } from "../cn";

const source = new URL(
  "../assets/session-bloom.jpg",
  import.meta.url,
).href;

/**
 * Temporary production-use crop of the selected Session Bloom exploration.
 * The handoff explicitly calls for a deterministic vector rebuild later; this
 * keeps the approved mark visible in the product without redrawing it in CSS.
 */
export function BrandMark({
  size = 20,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const sourceSize = 720;
  const mark = { x: 225, y: 68, width: 274, height: 315 };
  const scale = size / mark.height;

  return (
    <span
      aria-label="Cursor Note"
      className={cn("relative inline-block shrink-0 overflow-hidden", className)}
      style={{ width: size, height: size } as CSSProperties}
    >
      <img
        src={source}
        alt=""
        draggable={false}
        className="pointer-events-none absolute max-w-none select-none mix-blend-multiply dark:invert dark:mix-blend-screen"
        style={{
          width: sourceSize * scale,
          height: sourceSize * scale,
          left: -mark.x * scale,
          top: -mark.y * scale,
        }}
      />
    </span>
  );
}
