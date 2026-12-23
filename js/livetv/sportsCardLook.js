// MuiCardMath.kt: team colors in OKLCH, with a Bezier bridge in OKLab.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const rad = Math.PI / 180;
const distance = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};
const weight = (h, center, width) => Math.max(0, 1 - distance(h, center) / width);
const chroma = (a, b) => Math.sqrt(a * a + b * b);
const hue = (a, b) => (Math.atan2(b, a) / rad + 360) % 360;
const linear = (x) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
const srgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
const cube = (x) => x * x * x;
const tanh = (x) => {
  const e = Math.exp(2 * x);
  return (e - 1) / (e + 1);
};

export function matchCardStyle(id) {
  return id === "split" ? "split" : "gradient";
}

function normalize(rgb, split) {
  const [r, g, b] = rgb.map((x) => linear(x / 255));
  const l = Math.pow(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 1 / 3);
  const m = Math.pow(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 1 / 3);
  const s = Math.pow(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b, 1 / 3);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = chroma(a, y);
  if (c < 0.032) return [clamp(0.3 + 0.34 * L, 0.32, 0.54), 0.014, 262];
  const h = hue(a, y);
  const w = weight(h, 98, 56);
  return [
    mix(
      (split ? 0.42 : 0.35) + 0.08 * w,
      (split ? 0.63 : 0.7) + 0.13 * w,
      (clamp(L, 0.18, 0.86) - 0.18) / 0.68
    ),
    clamp(Math.max(c, 0.12) * (split ? 1.2 : 1.3), 0.096, 0.25),
    (h - 10 * w + 360) % 360
  ];
}

export function cardColorRgb([light, c, h]) {
  const L = clamp(light, 0, 1),
    ca = Math.cos(h * rad),
    cb = Math.sin(h * rad);
  const convert = (ch) => {
    const a = ch * ca,
      b = ch * cb;
    const l = cube(L + 0.3963377774 * a + 0.2158037573 * b);
    const m = cube(L - 0.1055613458 * a - 0.0638541728 * b);
    const s = cube(L - 0.0894841775 * a - 1.291485548 * b);
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ];
  };
  const fits = (lin) => lin.every((x) => x >= -0.0005 && x <= 1.0005);
  let lin = convert(c);
  if (!fits(lin)) {
    let lo = 0,
      hi = c;
    for (let i = 0; i < 13; i += 1) {
      const mid = (lo + hi) / 2;
      if (fits(convert(mid))) lo = mid;
      else hi = mid;
    }
    lin = convert(lo);
  }
  return lin.map((x) => Math.round(srgb(clamp(x, 0, 1)) * 255));
}

export function matchCardArt(left, right, choice) {
  const split = matchCardStyle(choice) === "split";
  const a = normalize(left, split),
    b = normalize(right, split);
  const [al, ac, ah] = a,
    [bl, bc, bh] = b;
  if (ac > 0.04 && bc > 0.04 && distance(ah, bh) < 26) {
    a[0] += al >= bl ? 0.05 : -0.06;
    b[0] += al >= bl ? -0.06 : 0.05;
  }
  if (split) {
    const half = ([l, c, h]) => [
      cardColorRgb([clamp(l + 0.21 * 0.75, 0.36, 0.84), c * 1.05, h]),
      cardColorRgb([l, c, h]),
      cardColorRgb([clamp(l - 0.21 * 1.1, 0.16, 0.68), c * 0.94, h])
    ];
    return { halves: [half(a), half(b)] };
  }
  const lab = ([l, c, h]) => [l, c * Math.cos(h * rad), c * Math.sin(h * rad)];
  const x = lab(a),
    y = lab(b);
  const pair = (one, two) => Math.max(one(ah) * two(bh), one(bh) * two(ah));
  const rg = pair(
    (h) => weight(h, 25, 45),
    (h) => weight(h, 145, 50)
  );
  const yb = pair(
    (h) => weight(h, 100, 50),
    (h) => weight(h, 262, 60)
  );
  const calm = clamp(1 - 0.65 * rg - 0.3 * yb, 0.1, 1);
  const lm =
    mix(Math.min(x[0], y[0]), (x[0] + y[0]) / 2, 0.4) *
    (1 - clamp(0.35 + 0.14 * rg + 0.06 * Math.min(1, distance(ah, bh) / 180), 0, 0.9));
  const control = [
    2 * lm - (x[0] + y[0]) / 2,
    (x[1] + y[1]) * (calm - 0.5),
    (x[2] + y[2]) * (calm - 0.5)
  ];
  const bw = (0.55 - 0.15) / 0.85,
    steep = mix(4.2, 0.75, bw),
    q = mix(2.2, 1.32, bw) / 1.6;
  const stops = [];
  for (let i = 0; i <= 14; i += 1) {
    let t = 0.5 + (0.5 * tanh(steep * ((2 * i) / 14 - 1))) / tanh(steep);
    t = t < 0.5 ? 0.5 * Math.pow(2 * t, q) : 1 - 0.5 * Math.pow(2 * (1 - t), q);
    const u = 1 - t;
    const [l, m, n] = x.map((v, j) => u * u * v + 2 * u * t * control[j] + t * t * y[j]);
    let h = hue(m, n);
    if (distance(h, 100) < 30 && l < 0.6) h -= 8 * weight(h, 100, 30);
    stops.push(cardColorRgb([l, chroma(m, n), h]));
  }
  const blooms = [a, b].map(([l, c, h]) =>
    cardColorRgb([clamp(l + 0.05, 0.46, 0.78), c * 1.08, h])
  );
  return { stops, blooms, bloomSize: [mix(72, 118, bw), mix(114, 162, bw)] };
}
