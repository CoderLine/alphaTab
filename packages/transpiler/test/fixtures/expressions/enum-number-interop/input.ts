/**
 * @public
 */
export enum Curve {
    Linear = 0,
    Concave = 1,
    Convex = 2
}

/**
 * Numeric enum members used where a plain `number` is expected:
 *  - `switch` on a number with enum `case` labels
 *  - equality between a number and an enum member
 *  - passing / assigning an enum member to a number
 *
 * @public
 */
export class EnumNumberInterop {
    public shape(curveType: number, x: number): number {
        switch (curveType) {
            case Curve.Concave:
                return x * x;
            case Curve.Convex:
                return Math.sqrt(x);
            default:
                return x;
        }
    }

    public isConvex(mode: number): boolean {
        return mode === Curve.Convex || Curve.Concave === mode;
    }

    public pack(curve: Curve, index: number): number {
        return (curve << 10) | index;
    }

    public widen(): number {
        const n: number = Curve.Convex;
        return this.take(Curve.Concave) + n;
    }

    public take(v: number): number {
        return v;
    }
}

/**
 * @public
 */
export class NarrowedMode {
    private _mode: number = 0;

    public setMode(mode: number): boolean {
        if (mode !== Curve.Linear && mode !== Curve.Convex) {
            return false;
        }
        this._mode = mode;
        return mode === Curve.Convex;
    }
}
