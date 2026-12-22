import sharp from 'sharp';

// Build time only (sharp). Picks the photos on a product family's tiles, so that three helmets are
// not three photos of the same helmet. It compares colours and names, nothing cleverer: it can
// tell a pink camper from a black ATV, not an ATV from a motorcycle painted like it.

/** A colour as OKLab lightness, red-green and blue-yellow, where distance is how different it looks. */
type Colour = [number, number, number];

export type PhotoLook = {
  /** The product's colours in GRID x GRID squares, its background cropped away. */
  colours: Colour[];
  /** The product's width over its height. */
  ratio: number;
  /** How much of the photo's edge is white or nearly: 1 for a shop's photo, 0 for a snapshot. */
  clean: number;
  /** How much of a square tile the product covers; a chart of small pictures covers little. */
  fill: number;
};

const GRID = 8;
const WHITE = 225;

function colour(rgb: Uint8Array, at: number): Colour {
  const [r, g, b] = [0, 1, 2].map(i => {
    const value = rgb[at + i]! / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as Colour;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** What a photo looks like, from its file or bytes. The thumbnail is plenty. */
export async function photoLook(photo: string | Buffer): Promise<PhotoLook> {
  const { data, info } = await sharp(photo)
    .flatten({ background: '#fff' })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const edge: number[] = [];
  for (let x = 0; x < width; x++) edge.push(x * 3, ((height - 1) * width + x) * 3);
  for (let y = 0; y < height; y++) edge.push(y * width * 3, (y * width + width - 1) * 3);
  const clean =
    edge.filter(at => Math.min(data[at]!, data[at + 1]!, data[at + 2]!) > WHITE).length /
    edge.length;

  // The product is whatever is not the colour most of the edge is, so white furniture on white
  // still counts by its shading.
  const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
  const background = [0, 1, 2].map(i => middle(edge.map(at => data[at + i]!)));
  let covered = 0;
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      if (background.every((value, i) => Math.abs(value - data[at + i]!) <= 12)) continue;
      covered++;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const box =
    right > left && bottom > top
      ? { left, top, width: right - left + 1, height: bottom - top + 1 }
      : { left: 0, top: 0, width, height };
  const small = await sharp(data, { raw: { width, height, channels: 3 } })
    .extract(box)
    .resize(GRID, GRID, { fit: 'fill' })
    .raw()
    .toBuffer();
  return {
    colours: Array.from({ length: GRID * GRID }, (_, i) => colour(small, i * 3)),
    ratio: box.width / box.height,
    clean,
    fill: covered / Math.max(width, height) ** 2,
  };
}

/** How different two photos look: near 0 for the same product, 0.3 and up for clearly unlike ones. */
export function difference(a: PhotoLook, b: PhotoLook): number {
  // Hue counts double: a red and a blue toy differ more to the eye than a light and a dark one.
  const apart = a.colours.reduce((sum, [l, red, blue], i) => {
    const [l2, red2, blue2] = b.colours[i]!;
    return sum + Math.hypot(l - l2, 2 * (red - red2), 2 * (blue - blue2));
  }, 0);
  return apart / a.colours.length + 0.04 * Math.abs(Math.log(a.ratio / b.ratio));
}

/** Tried in turn until there are enough: ever less different, then sharing a name, then unclear. */
const STEPS = [
  { apart: 0.32 },
  { apart: 0.28 },
  { apart: 0.24 },
  { apart: 0.2 },
  { apart: 0.28, sameName: true },
  { apart: 0.16 },
  { apart: 0.2, sameName: true },
  { apart: 0.16, clean: 0.5 },
  { apart: 0.12, sameName: true },
  { apart: 0.16, sameName: true, clean: 0 },
  { apart: 0.1, sameName: true, clean: 0 },
];
const CLEAN = 0.9;
const FILL = 0.18;
/** Closer than this, two photos could be of one product. Never both on a page. */
const SAME = 0.1;

const nameWords = (name: string) =>
  new Set(
    name
      .toLowerCase()
      .replace(/['’]s?\b/g, '')
      .split(/[^\p{L}]+/u)
      .filter(word => word.length > 2)
      .map(word => word.replace(/s$/, ''))
  );

export type Pictured = { name: string; look: PhotoLook };

/**
 * Up to `count` of `candidates` that look and are called different things, favouring earlier ones
 * and clear photos. `others` are already on the page, and none of them is repeated. Returns fewer
 * rather than a repeat.
 */
export function pickVaried<T extends Pictured>(
  candidates: T[],
  count: number,
  others: Pictured[] = []
): T[] {
  const words = new Map(candidates.map(item => [item, nameWords(item.name)]));
  const uses = new Map<string, number>();
  for (const set of words.values())
    for (const word of set) uses.set(word, (uses.get(word) ?? 0) + 1);
  // A word many of them share, such as "helmet" among helmets, says nothing about which is which.
  const shareName = (a: T, b: T) =>
    [...words.get(a)!].some(
      word => words.get(b)!.has(word) && uses.get(word)! <= candidates.length * 0.4
    );

  const picks: T[] = [];
  for (const { apart, sameName = false, clean = CLEAN } of STEPS) {
    for (const item of candidates) {
      if (picks.length === count) return picks;
      const { look } = item;
      if (picks.includes(item) || look.clean < clean || (clean >= CLEAN && look.fill < FILL))
        continue;
      if (picks.some(pick => difference(pick.look, look) < apart)) continue;
      if (others.some(other => difference(other.look, look) < SAME)) continue;
      if (!sameName && picks.some(pick => shareName(pick, item))) continue;
      picks.push(item);
    }
  }
  return picks;
}
