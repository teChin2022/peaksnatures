import { useId } from "react";
import { Star } from "lucide-react";

// Mist Ridge star: 4.6:1 on Pine Mist; the empty outline is Line Strong.
const ON = "#8A6A2F";
const OFF = "#8A948F";

export function StarRating({ rating, size = 16 }: { rating: number; size?: number }) {
  const halfId = useId();
  // Never rounds up (re-critique 2026-12-16): 4.5-4.9 show 4½ stars, not five full ones.
  const halves = Math.floor(rating * 2);
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => {
        const full = star * 2 <= halves;
        const half = !full && star * 2 - 1 === halves;
        return (
          // One svg per star, half or not: the pop-in stagger counts them by nth-child.
          <Star
            key={star}
            className="shrink-0"
            aria-hidden="true"
            style={{
              width: size,
              height: size,
              fill: full ? ON : half ? `url(#${halfId})` : "transparent",
              color: full || half ? ON : OFF,
            }}
          >
            {half && (
              <defs>
                <linearGradient id={halfId}>
                  <stop offset="50%" stopColor={ON} />
                  <stop offset="50%" stopColor="transparent" />
                </linearGradient>
              </defs>
            )}
          </Star>
        );
      })}
    </div>
  );
}
