export interface BudgetRow {
    budget: string;
    scene: string;
    metric: string;
    value: number | null;
    max: number;
    ok: boolean;
}
export function evaluate(result: object, budgets: object): { rows: BudgetRow[]; misses: number; unmatched: string[] };
