type Point = [number, number];

// Shoulder to elbow is one bone. The sleeve has already covered the
// proximal part of it, regardless of the angle or length of the cuff.
export function fitArm(
  shoulder: {cuff: Point; covered: number}, guide: Point, target: Point,
  upper: number, lower: number, freeSwing = false,
): { elbow: Point; wrist: Point } {
  const [x, y] = shoulder.cuff;
  const dx = guide[0] - x, dy = guide[1] - y;
  const hint = Math.hypot(dx, dy);
  const exposed = Math.min(hint, Math.max(0, upper - shoulder.covered));
  const tx = target[0] - x, ty = target[1] - y;
  const reach = Math.hypot(tx, ty);
  let angle = Math.atan2(dy, dx);
  // For a fixed contact (menu, hip or serving tray), move the elbow
  // toward the target only as much as the forearm's reach requires.
  if (!freeSwing && reach > .001 && exposed > .001) {
    const limit = (exposed ** 2 + reach ** 2 - lower ** 2) / (2 * exposed * reach);
    if (limit >= 1) angle = Math.atan2(ty, tx);
    else if (limit > -1) {
      const arc = Math.acos(limit);
      const offset = Math.atan2(tx * dy - ty * dx, tx * dx + ty * dy);
      angle = Math.atan2(ty, tx) + Math.min(arc, Math.max(-arc, offset));
    }
  }
  const elbow: Point = [x + Math.cos(angle) * exposed, y + Math.sin(angle) * exposed];
  // Keep the exact contact point when it lies inside the reach envelope.
  if (!freeSwing && reach <= exposed + lower && reach >= exposed - lower) {
    return { elbow, wrist: target };
  }
  const origin = freeSwing ? guide : elbow;
  const wx = target[0] - origin[0], wy = target[1] - origin[1];
  const scale = lower / Math.max(lower, Math.hypot(wx, wy));
  return { elbow, wrist: [elbow[0] + wx * scale, elbow[1] + wy * scale] };
}
