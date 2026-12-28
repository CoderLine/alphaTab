/**
 * @public
 */
export class ByteOrderMark {
    public raw(): string {
        return "﻿<?xml?>";
    }

    public escaped(): string {
        return "\uFEFF<?xml?>";
    }

    public template(): string {
        return `﻿<?xml?>`;
    }

    public templateHead(value: string): string {
        return `﻿<${value}>`;
    }

    public inner(): string {
        return "a﻿b";
    }
}
