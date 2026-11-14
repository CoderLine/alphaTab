import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

// Writes src/rendering/glyphs/AttributionOutlines.ts from the Semibold cut of the official alphaTab logo in the website
// brand assets. The regular logo's strokes are too thin at the attribution's cap height of about 7 px.
// Usage: npm run attribution-outlines (formats the output with biome)
//
// The logo paths use arcs, quadratic and relative commands and the even-odd fill rule. The attribution is filled
// with the staff lines (nonzero winding on every canvas), so the paths are converted to absolute lines and cubics,
// and every contour is oriented by its nesting depth: holes wind opposite to the contour around them.

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));
const root = path.resolve(__dirname, '..');
const logoFile = path.resolve(root, '..', '..', 'website', 'static', 'img', 'brand', 'alphatab-official-logo-semibold.svg');
const output = path.resolve(root, 'src', 'rendering', 'glyphs', 'AttributionOutlines.ts');

/** Stored coordinates are logo units times this factor, rounded. */
const Precision = 100;

const MoveTo = 0;
const LineTo = 1;
const CubicTo = 2;
const Close = 3;

type Point = [number, number];
interface Segment {
    // a line has no control points
    c1?: Point;
    c2?: Point;
    to: Point;
}
interface Contour {
    start: Point;
    segments: Segment[];
}

function tokenize(d: string): (string | number)[] {
    const tokens: (string | number)[] = [];
    const re = /([A-Za-z])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
    let m: RegExpExecArray | null = re.exec(d);
    while (m !== null) {
        tokens.push(m[1] !== undefined ? m[1] : Number.parseFloat(m[2]));
        m = re.exec(d);
    }
    return tokens;
}

/** Arc from p0 to p (SVG endpoint parameterization) as cubics of at most 90 degrees each. */
function arcToCubics(
    p0: Point,
    rxIn: number,
    ryIn: number,
    angleDeg: number,
    largeArc: boolean,
    sweep: boolean,
    p: Point
): Segment[] {
    let rx = Math.abs(rxIn);
    let ry = Math.abs(ryIn);
    if (rx === 0 || ry === 0 || (p0[0] === p[0] && p0[1] === p[1])) {
        return [{ to: p }];
    }
    const phi = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const dx = (p0[0] - p[0]) / 2;
    const dy = (p0[1] - p[1]) / 2;
    const x1 = cos * dx + sin * dy;
    const y1 = -sin * dx + cos * dy;
    const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
    if (lambda > 1) {
        rx *= Math.sqrt(lambda);
        ry *= Math.sqrt(lambda);
    }
    const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
    const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
    let coef = Math.sqrt(Math.max(0, num / den));
    if (largeArc === sweep) {
        coef = -coef;
    }
    const cx1 = (coef * rx * y1) / ry;
    const cy1 = (-coef * ry * x1) / rx;
    const cx = cos * cx1 - sin * cy1 + (p0[0] + p[0]) / 2;
    const cy = sin * cx1 + cos * cy1 + (p0[1] + p[1]) / 2;
    const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const theta1 = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
    let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
    if (!sweep && delta > 0) {
        delta -= 2 * Math.PI;
    } else if (sweep && delta < 0) {
        delta += 2 * Math.PI;
    }
    const count = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)));
    const step = delta / count;
    const k = (4 / 3) * Math.tan(step / 4);
    const point = (t: number): Point => {
        const ex = rx * Math.cos(t);
        const ey = ry * Math.sin(t);
        return [cx + cos * ex - sin * ey, cy + sin * ex + cos * ey];
    };
    const derivative = (t: number): Point => {
        const ex = -rx * Math.sin(t);
        const ey = ry * Math.cos(t);
        return [cos * ex - sin * ey, sin * ex + cos * ey];
    };
    const segments: Segment[] = [];
    for (let i = 0; i < count; i++) {
        const t0 = theta1 + i * step;
        const t1 = t0 + step;
        const a = point(t0);
        const b = i === count - 1 ? p : point(t1);
        const da = derivative(t0);
        const db = derivative(t1);
        segments.push({ c1: [a[0] + k * da[0], a[1] + k * da[1]], c2: [b[0] - k * db[0], b[1] - k * db[1]], to: b });
    }
    return segments;
}

function parsePath(d: string): Contour[] {
    const tokens = tokenize(d);
    const contours: Contour[] = [];
    let current: Contour | null = null;
    let pos: Point = [0, 0];
    let lastCommand = '';
    let i = 0;
    const num = () => tokens[i++] as number;
    while (i < tokens.length) {
        let command: string;
        if (typeof tokens[i] === 'string') {
            command = tokens[i++] as string;
        } else {
            // implicit repetition; a repeated moveto is a lineto
            command = lastCommand === 'M' ? 'L' : lastCommand === 'm' ? 'l' : lastCommand;
        }
        const rel = command === command.toLowerCase();
        const base = (): Point => (rel ? pos : [0, 0]);
        const push = (s: Segment) => {
            current!.segments.push(s);
            pos = s.to;
        };
        switch (command.toUpperCase()) {
            case 'M': {
                const b = base();
                pos = [b[0] + num(), b[1] + num()];
                current = { start: pos, segments: [] };
                contours.push(current);
                break;
            }
            case 'L': {
                const b = base();
                push({ to: [b[0] + num(), b[1] + num()] });
                break;
            }
            case 'H':
                push({ to: [(rel ? pos[0] : 0) + num(), pos[1]] });
                break;
            case 'V':
                push({ to: [pos[0], (rel ? pos[1] : 0) + num()] });
                break;
            case 'C': {
                const b = base();
                const c1: Point = [b[0] + num(), b[1] + num()];
                const c2: Point = [b[0] + num(), b[1] + num()];
                const to: Point = [b[0] + num(), b[1] + num()];
                push({ c1, c2, to });
                break;
            }
            case 'Q': {
                const b = base();
                const qp: Point = [b[0] + num(), b[1] + num()];
                const to: Point = [b[0] + num(), b[1] + num()];
                const p0 = pos;
                push({
                    c1: [p0[0] + (2 / 3) * (qp[0] - p0[0]), p0[1] + (2 / 3) * (qp[1] - p0[1])],
                    c2: [to[0] + (2 / 3) * (qp[0] - to[0]), to[1] + (2 / 3) * (qp[1] - to[1])],
                    to
                });
                break;
            }
            case 'A': {
                const rx = num();
                const ry = num();
                const angleDeg = num();
                const largeArc = num() !== 0;
                const sweep = num() !== 0;
                const b = base();
                const to: Point = [b[0] + num(), b[1] + num()];
                for (const s of arcToCubics(pos, rx, ry, angleDeg, largeArc, sweep, to)) {
                    push(s);
                }
                break;
            }
            case 'Z':
                if (current) {
                    pos = current.start;
                }
                break;
            default:
                throw new Error(`unsupported path command ${command} in the logo`);
        }
        lastCommand = command;
    }
    return contours;
}

/** The contour as a polygon, cubics sampled, for area and containment. */
function polygon(c: Contour): Point[] {
    const pts: Point[] = [c.start];
    let p0 = c.start;
    for (const s of c.segments) {
        if (s.c1 && s.c2) {
            for (let k = 1; k <= 8; k++) {
                const t = k / 8;
                const u = 1 - t;
                pts.push([
                    u * u * u * p0[0] + 3 * u * u * t * s.c1[0] + 3 * u * t * t * s.c2[0] + t * t * t * s.to[0],
                    u * u * u * p0[1] + 3 * u * u * t * s.c1[1] + 3 * u * t * t * s.c2[1] + t * t * t * s.to[1]
                ]);
            }
        } else {
            pts.push(s.to);
        }
        p0 = s.to;
    }
    return pts;
}

function signedArea(pts: Point[]): number {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[(i + 1) % pts.length];
        a += x0 * y1 - x1 * y0;
    }
    return a / 2;
}

function contains(pts: Point[], p: Point): boolean {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i];
        const [xj, yj] = pts[j];
        if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside;
}

function reversed(c: Contour): Contour {
    const points: Point[] = [c.start];
    for (const s of c.segments) {
        points.push(s.to);
    }
    const segments: Segment[] = [];
    for (let i = c.segments.length - 1; i >= 0; i--) {
        const s = c.segments[i];
        const to = points[i];
        segments.push(s.c1 && s.c2 ? { c1: s.c2, c2: s.c1, to } : { to });
    }
    return { start: points[points.length - 1], segments };
}

/** Holes wind opposite to the contour around them, so nonzero filling equals the even-odd fill of the logo. */
function orient(contours: Contour[]): Contour[] {
    const polys = contours.map(polygon);
    const areas = polys.map(p => Math.abs(signedArea(p)));
    return contours.map((c, i) => {
        // the start of a contour lies inside every larger contour around it
        let depth = 0;
        for (let j = 0; j < contours.length; j++) {
            if (j !== i && areas[j] > areas[i] && contains(polys[j], c.start)) {
                depth++;
            }
        }
        const wantPositive = depth % 2 === 0;
        return signedArea(polys[i]) > 0 === wantPositive ? c : reversed(c);
    });
}

const svg = fs.readFileSync(logoFile, 'utf-8');
const paths: Map<string, string> = new Map();
for (const m of svg.matchAll(/<path id="([^"]*)"[^>]*\sd="([^"]*)"/g)) {
    paths.set(m[1], m[2]);
}
const note = paths.get('Note');
const alpha = paths.get('αlphα');
const tab = paths.get('Tab');
if (!note || !alpha || !tab) {
    throw new Error(`the logo must contain the paths Note, αlphα and Tab, found ${[...paths.keys()].join(', ')}`);
}

const contours: Contour[] = [];
for (const d of [note, alpha, tab]) {
    for (const c of orient(parsePath(d))) {
        contours.push(c);
    }
}

let minX = Number.POSITIVE_INFINITY;
let minY = Number.POSITIVE_INFINITY;
let maxX = Number.NEGATIVE_INFINITY;
let maxY = Number.NEGATIVE_INFINITY;
for (const c of contours) {
    for (const p of polygon(c)) {
        minX = Math.min(minX, p[0]);
        minY = Math.min(minY, p[1]);
        maxX = Math.max(maxX, p[0]);
        maxY = Math.max(maxY, p[1]);
    }
}
// the T, the first contour of "Tab", gives the cap height and the baseline the label aligns with
let tabTop = Number.POSITIVE_INFINITY;
let tabBottom = Number.NEGATIVE_INFINITY;
for (const p of polygon(parsePath(tab)[0])) {
    tabTop = Math.min(tabTop, p[1]);
    tabBottom = Math.max(tabBottom, p[1]);
}

// origin: left edge of the logo, on the baseline
const ox = minX;
const oy = tabBottom;
const q = (v: number) => Math.round(v * Precision);
const commands: number[] = [];
for (const c of contours) {
    commands.push(MoveTo, q(c.start[0] - ox), q(c.start[1] - oy));
    for (const s of c.segments) {
        if (s.c1 && s.c2) {
            commands.push(
                CubicTo,
                q(s.c1[0] - ox),
                q(s.c1[1] - oy),
                q(s.c2[0] - ox),
                q(s.c2[1] - oy),
                q(s.to[0] - ox),
                q(s.to[1] - oy)
            );
        } else {
            commands.push(LineTo, q(s.to[0] - ox), q(s.to[1] - oy));
        }
    }
    commands.push(Close);
}
const bounds = [q(minX - ox), q(minY - oy), q(maxX - ox), q(maxY - oy)];

const source = `/**
 * Outline data for \`AttributionGlyph\`, generated by \`npm run attribution-outlines\` from the Semibold cut of the official
 * alphaTab logo (\`website/static/img/brand/alphatab-official-logo-semibold.svg\`), all its parts in one fill.
 * Commands: 0 = moveTo(x, y), 1 = lineTo(x, y), 2 = cubicTo(c1x, c1y, c2x, c2y, x, y), 3 = close.
 * Coordinates are logo units times ${Precision}, y pointing down, the origin at the left edge on the baseline of "Tab";
 * contours are oriented for nonzero filling.
 * @internal
 */
export class AttributionOutlines {
    /** The cap height of "Tab" in outline units. */
    public static readonly capHeight: number = ${q(tabBottom - tabTop)};
    public static readonly logo: number[] = ${JSON.stringify(commands)};
    /** \`[left, top, right, bottom]\` of the logo in outline units. */
    public static readonly logoBounds: number[] = ${JSON.stringify(bounds)};
}
`;

await fs.promises.writeFile(output, source);
