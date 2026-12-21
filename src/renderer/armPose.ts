type Point = [number, number];

// In the turned dress the forearms point forward. The far elbow stays
// close to the waist while its wrist just clears the skirt. All positions
// are in torso space, before the left-facing reflection.
export function dizzyRestArm(profile: boolean, side: number, sway: number): { elbow: Point; wrist: Point } {
  if (profile) {
    return {
      elbow: [side < 0 ? -16.2 : 9.9, -41],
      wrist: [(side < 0 ? -12.7 : 16.2) + .45 * sway, (side < 0 ? -35.6 : -36.6) + .28 * sway],
    };
  }
  return {
    elbow: [side * 17.4, -41],
    wrist: [side * (15.3 + .45 * sway), -35.1 + .28 * sway],
  };
}

// Invert the torso transform so the mop stays on the floor. The lower
// grip travels less than the mop head, steering a fixed-length shaft.
export function mopStroke(sweep: number, bob: number) {
  const lean = .21 + .09 * sweep;
  const floorX = 3 + 15 * sweep;
  const floorY = 39 - bob;
  const base: Point = [
    floorX * Math.cos(lean) + floorY * Math.sin(lean),
    floorY * Math.cos(lean) - floorX * Math.sin(lean) - 32,
  ];
  const gripX = 4 + 3 * sweep;
  const lowerHeight = 43;
  const angle = -lean - Math.asin((floorX - gripX) / lowerHeight);
  const sin = Math.sin(angle), cos = Math.cos(angle);
  // The centre of the curled fingers is 3.45 units beyond the wrist
  // in the painted knuckles frame. Put that centre on the pole.
  function wrist(height: number, side: number): Point {
    const offset = side * 3.45;
    return [base[0] + height * sin + offset * cos, base[1] - height * cos + offset * sin];
  }
  return { base, angle, lean, upper: wrist(lowerHeight + 9, -1), lower: wrist(lowerHeight, 1) };
}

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
