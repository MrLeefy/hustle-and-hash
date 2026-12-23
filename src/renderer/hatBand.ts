type Point = readonly [number, number];

// The sailor cap's band is painted in the same violet as Dizzy's own hair, so
// color alone cannot tell them apart. These outlines follow the ink around the
// band and its bow on a head tile 384 wide, one entry for each direction.
const tilted: Point[] = [[96, 145], [110, 137], [125, 131.5], [145, 128], [170, 127], [190, 129.5], [215, 136], [240, 146],
  [262, 158], [282, 174], [295, 186], [302, 170], [285, 140], [250, 104], [190, 74], [140, 82], [96, 122]];
const bands: readonly (readonly Point[])[][] = [
  [tilted],
  [tilted],
  [[[93, 175], [105, 164], [120, 154], [140, 145], [165, 138], [185, 136], [205, 136], [225, 140], [245, 148], [265, 159],
    [280, 169], [295, 182], [302, 165], [285, 135], [250, 105], [200, 82], [150, 90], [105, 125], [90, 155]]],
  [[[92, 162], [140, 148], [195, 146], [250, 149], [299, 166], [297, 190], [284, 195.5], [240, 187], [206, 179], [185, 179], [150, 186], [92, 195]],
    [[206, 177], [212, 164], [240, 186], [254, 229], [232, 222], [216, 238]],
    [[185, 170], [165, 168], [150, 192], [139, 229], [160, 222], [176, 240]]],
];

/** Whether hair dye must skip this spot. The key is the hat and direction. */
export function onHatBand(key: string, x: number, y: number): boolean {
  if (!key.startsWith('sailor_cap')) return false;
  return bands[+key.slice(-1)]?.some(outline => outline.reduce((inside, [ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    return ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !inside : inside;
  }, false)) ?? false;
}
