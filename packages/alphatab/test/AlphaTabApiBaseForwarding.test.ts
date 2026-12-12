/** @target web */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { AlphaTabEngine } from '@coderline/alphatab/AlphaTabEngine';
import { describe, expect, it } from 'vitest';

/**
 * The public engine members the API object does not forward.
 */
type EngineOnly = 'start' | 'isLoadPending' | 'loadGeneration' | 'loadSource' | 'state';

/**
 * The internal API object members without engine counterpart.
 */
type ApiOnly = 'engine';

type Engine = AlphaTabEngine<unknown>;
type Api = AlphaTabApiBase<unknown>;

/**
 * `true` for an empty key set, otherwise the keys, so a type error names them.
 */
type NoKeys<T> = [T] extends [never] ? true : T;

/**
 * The assertions are compile-time checks: `npm run typecheck` fails and names the members that break them.
 * Vitest does not typecheck, the runtime expectations always hold.
 */
describe('AlphaTabApiBaseForwardingTests', () => {
    it('forwards-every-engine-member', () => {
        const missingOnApi: NoKeys<Exclude<keyof Engine, keyof Api | EngineOnly>> = true;
        expect(missingOnApi).toBe(true);
    });

    it('has-no-api-member-without-engine-member', () => {
        const missingOnEngine: NoKeys<Exclude<keyof Api, keyof Engine | ApiOnly>> = true;
        expect(missingOnEngine).toBe(true);
    });

    it('lists-only-existing-engine-members', () => {
        const staleEngineOnly: NoKeys<Exclude<EngineOnly, keyof Engine>> = true;
        expect(staleEngineOnly).toBe(true);
    });
});
