/** Everything a demo needs to draw one frame. Positions and sizes are fractions of the panel. */
export interface Frame {
  /** Pointer position, 0..1 from the top-left */
  x: number;
  y: number;
  /** Fraction of panel width */
  radius: number;
  softness: number;
  /** Ripple strength in pixels at 600px wide; 0 = off */
  ripple: number;
  time: number;
}
