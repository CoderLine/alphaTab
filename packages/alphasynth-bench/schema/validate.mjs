// Minimal JSON-Schema (draft 2020-12 subset) validator, so the bench needs no extra dependency.
// Supported keywords: type (string or array), const, enum, required, properties,
// additionalProperties (boolean), items, minItems, minimum, exclusiveMinimum, maximum, $ref (#/$defs/<name>).

function typeOf(v) {
    if (v === null) {
        return 'null';
    }
    if (Array.isArray(v)) {
        return 'array';
    }
    if (typeof v === 'number') {
        return Number.isInteger(v) ? 'integer' : 'number';
    }
    return typeof v;
}

function typeMatches(actual, expected) {
    return actual === expected || (expected === 'number' && actual === 'integer');
}

function resolveRef(root, ref) {
    const m = /^#\/\$defs\/(.+)$/.exec(ref);
    if (!m || !root.$defs || !(m[1] in root.$defs)) {
        throw new Error(`unsupported $ref '${ref}'`);
    }
    return root.$defs[m[1]];
}

function check(root, schema, value, path, errors) {
    if (schema.$ref) {
        check(root, resolveRef(root, schema.$ref), value, path, errors);
        return;
    }
    const actual = typeOf(value);
    if (schema.type !== undefined) {
        const types = Array.isArray(schema.type) ? schema.type : [schema.type];
        if (!types.some(t => typeMatches(actual, t))) {
            errors.push(`${path}: expected ${types.join('|')}, got ${actual}`);
            return;
        }
    }
    if ('const' in schema && value !== schema.const) {
        errors.push(`${path}: expected const ${JSON.stringify(schema.const)}`);
    }
    if (schema.enum && !schema.enum.includes(value)) {
        errors.push(`${path}: ${JSON.stringify(value)} not in ${JSON.stringify(schema.enum)}`);
    }
    if (actual === 'number' || actual === 'integer') {
        if (!Number.isFinite(value)) {
            errors.push(`${path}: not finite`);
        }
        if (schema.minimum !== undefined && value < schema.minimum) {
            errors.push(`${path}: ${value} < minimum ${schema.minimum}`);
        }
        if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
            errors.push(`${path}: ${value} <= exclusiveMinimum ${schema.exclusiveMinimum}`);
        }
        if (schema.maximum !== undefined && value > schema.maximum) {
            errors.push(`${path}: ${value} > maximum ${schema.maximum}`);
        }
    }
    if (actual === 'object') {
        for (const key of schema.required ?? []) {
            if (!(key in value)) {
                errors.push(`${path}: missing required '${key}'`);
            }
        }
        const props = schema.properties ?? {};
        for (const [key, v] of Object.entries(value)) {
            if (key in props) {
                check(root, props[key], v, `${path}.${key}`, errors);
            } else if (schema.additionalProperties === false) {
                errors.push(`${path}: unexpected property '${key}'`);
            }
        }
    }
    if (actual === 'array') {
        if (schema.minItems !== undefined && value.length < schema.minItems) {
            errors.push(`${path}: ${value.length} items < minItems ${schema.minItems}`);
        }
        if (schema.items) {
            value.forEach((item, i) => {
                check(root, schema.items, item, `${path}[${i}]`, errors);
            });
        }
    }
}

/** Returns a list of human-readable violations; empty when `value` conforms to `schema`. */
export function validate(schema, value) {
    const errors = [];
    check(schema, schema, value, '$', errors);
    return errors;
}
