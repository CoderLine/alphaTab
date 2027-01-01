/** @internal */
export class Point {
    public x: number;

    public constructor(x: number) {
        this.x = x;
    }

    /** @constructs */
    public static of(x: number): Point {
        return x > 0 ? new Point(x) : new Point(0);
    }

    /** @constructs */
    public static ofOther(x: number): Point {
        const other = new Point(x);
        const point = new Point(other.x);
        return point;
    }

    /** @constructs */
    public static ofTwo(x: number): Point {
        const point = new Point(x),
            _other = 1;
        return point;
    }

    /** @constructs */
    public copy(): Point {
        return new Point(this.x);
    }

    /** @constructs */
    public static origin(): Point {
        return new Origin();
    }
}

/** @internal */
export class Origin extends Point {
    public constructor() {
        super(0);
    }
}
