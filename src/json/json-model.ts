import {
    JsonFormMode,
    JsonFormSchema,
    JsonSchemaField,
    JsonValueKind,
} from '../core/types';

export type PrimitiveParseResult =
    | {
          ok: true;
          value: string | number | boolean | null;
          detectedType: 'string' | 'number' | 'boolean' | 'null';
      }
    | {
          ok: false;
          error: string;
      };

const STRICT_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export function parsePrimitiveInput(raw: string): PrimitiveParseResult {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) {
        return {
            ok: false,
            error: 'Empty value. Enter a number, true/false/null, or wrap string in "..." / \'...\'.',
        };
    }

    const first = trimmed[0];
    if (first === '"' || first === "'") {
        if (trimmed.length < 2 || trimmed[trimmed.length - 1] !== first) {
            return {
                ok: false,
                error: `Unclosed string quote (${first}). Close with ${first}.`,
            };
        }
        const inner = trimmed.slice(1, -1);
        if (first === '"') {
            try {
                const decoded = JSON.parse(`"${inner.replace(/\\"/g, '"').replace(/"/g, '\\"')}"`);
                return { ok: true, value: String(decoded), detectedType: 'string' };
            } catch {
                return {
                    ok: true,
                    value: inner.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\'),
                    detectedType: 'string',
                };
            }
        }
        return {
            ok: true,
            value: inner
                .replace(/\\'/g, "'")
                .replace(/\\n/g, '\n')
                .replace(/\\t/g, '\t')
                .replace(/\\\\/g, '\\'),
            detectedType: 'string',
        };
    }

    if (trimmed === 'true') {
        return { ok: true, value: true, detectedType: 'boolean' };
    }
    if (trimmed === 'false') {
        return { ok: true, value: false, detectedType: 'boolean' };
    }
    if (trimmed === 'null') {
        return { ok: true, value: null, detectedType: 'null' };
    }

    if (STRICT_NUMBER_RE.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isFinite(num)) {
            return { ok: true, value: num, detectedType: 'number' };
        }
    }

    return {
        ok: false,
        error: 'Invalid number. Wrap text in "..." or \'...\' for string, or enter a valid number.',
    };
}

export function formatPrimitiveForInput(val: any): string {
    if (typeof val === 'string') {
        return JSON.stringify(val);
    }
    if (typeof val === 'number' || typeof val === 'boolean') {
        return String(val);
    }
    if (val === null || val === undefined) {
        return 'null';
    }
    return JSON.stringify(String(val));
}

export function getJsonValueKind(val: any): JsonValueKind {
    if (Array.isArray(val)) return 'array';
    if (val !== null && typeof val === 'object') return 'object';
    return 'primitive';
}

function cloneJsonSafe<T>(val: T): T {
    if (val === undefined) return undefined as unknown as T;
    try {
        return JSON.parse(JSON.stringify(val));
    } catch {
        return val;
    }
}

export function defaultValueForSchemaField(field: JsonSchemaField): any {
    if (field.kind === 'object') {
        const obj: Record<string, any> = {};
        if (field.fields && field.fields.length > 0) {
            for (const sub of field.fields) {
                obj[sub.name] = defaultValueForSchemaField(sub);
            }
        }
        if (field.defaultValue !== null && typeof field.defaultValue === 'object' && !Array.isArray(field.defaultValue)) {
            return { ...obj, ...cloneJsonSafe(field.defaultValue) };
        }
        return obj;
    }
    if (field.kind === 'array') {
        return Array.isArray(field.defaultValue) ? cloneJsonSafe(field.defaultValue) : [];
    }
    if (field.defaultValue !== undefined) {
        return cloneJsonSafe(field.defaultValue);
    }
    if (field.primitiveHint === 'string') return '';
    if (field.primitiveHint === 'boolean') return false;
    return 0;
}

export function defaultValueForKind(kind: JsonValueKind, schemaField?: JsonSchemaField): any {
    if (schemaField && schemaField.kind === kind) {
        return defaultValueForSchemaField(schemaField);
    }
    if (kind === 'object') return {};
    if (kind === 'array') return [];
    if (schemaField?.primitiveHint === 'string') return '';
    if (schemaField?.primitiveHint === 'boolean') return false;
    return 0;
}

function reconcileFieldValue(existing: any, field: JsonSchemaField, mode: JsonFormMode): any {
    if (field.kind === 'object') {
        const srcObj = existing !== null && typeof existing === 'object' && !Array.isArray(existing) ? existing : null;
        if (!srcObj) {
            return defaultValueForSchemaField(field);
        }
        if (!field.fields || field.fields.length === 0) {
            return cloneJsonSafe(srcObj);
        }
        const out: Record<string, any> = {};
        const fieldMap = new Map(field.fields.map((f) => [f.name, f]));
        for (const sub of field.fields) {
            if (Object.prototype.hasOwnProperty.call(srcObj, sub.name)) {
                out[sub.name] = reconcileFieldValue(srcObj[sub.name], sub, mode);
            } else {
                out[sub.name] = defaultValueForSchemaField(sub);
            }
        }
        if (mode === 'soft') {
            for (const key of Object.keys(srcObj)) {
                if (!fieldMap.has(key)) {
                    out[key] = cloneJsonSafe(srcObj[key]);
                }
            }
        }
        return out;
    }

    if (field.kind === 'array') {
        if (!Array.isArray(existing)) {
            return [];
        }
        if (field.elementSchema) {
            return existing.map((item) => reconcileFieldValue(item, field.elementSchema!, mode));
        }
        return cloneJsonSafe(existing);
    }

    // Primitive field
    if (mode === 'soft') {
        return cloneJsonSafe(existing);
    }

    const curKind = getJsonValueKind(existing);
    if (curKind !== 'primitive') {
        return defaultValueForSchemaField(field);
    }
    if (field.primitiveHint === 'number' && typeof existing !== 'number') {
        const coerced = Number(existing);
        return Number.isFinite(coerced) ? coerced : (typeof field.defaultValue === 'number' ? field.defaultValue : 0);
    }
    if (field.primitiveHint === 'string' && typeof existing !== 'string') {
        return existing === null || existing === undefined ? '' : String(existing);
    }
    if (field.primitiveHint === 'boolean' && typeof existing !== 'boolean') {
        return Boolean(existing);
    }
    return existing;
}

export function bakeObjectFromSchema(schema: JsonFormSchema, existingData?: any): Record<string, any> {
    const src = existingData !== null && typeof existingData === 'object' && !Array.isArray(existingData) ? existingData : {};
    const out: Record<string, any> = {};
    for (const field of schema.fields) {
        if (Object.prototype.hasOwnProperty.call(src, field.name)) {
            out[field.name] = reconcileFieldValue(src[field.name], field, 'strict');
        } else {
            out[field.name] = defaultValueForSchemaField(field);
        }
    }
    return out;
}

export interface ReconcileSchemaResult {
    nextData: Record<string, any>;
    addedKeys: string[];
    removedEntries: Array<{ key: string; value: any }>;
    diskChanged: boolean;
    nextKnownFieldNames: string[];
}

export function reconcileDataWithSchema(
    data: any,
    schema: JsonFormSchema,
    mode: JsonFormMode,
    prevKnownFieldNames?: string[]
): ReconcileSchemaResult {
    const src = data !== null && typeof data === 'object' && !Array.isArray(data) ? data : {};
    const srcKeys = Object.keys(src);
    const schemaMap = new Map(schema.fields.map((f) => [f.name, f]));
    const prevKnownSet = new Set(prevKnownFieldNames || []);

    const nextData: Record<string, any> = {};
    const addedKeys: string[] = [];
    const removedEntries: Array<{ key: string; value: any }> = [];

    for (const field of schema.fields) {
        if (Object.prototype.hasOwnProperty.call(src, field.name)) {
            nextData[field.name] = reconcileFieldValue(src[field.name], field, mode);
        } else {
            nextData[field.name] = defaultValueForSchemaField(field);
            addedKeys.push(field.name);
        }
    }

    for (const key of srcKeys) {
        if (schemaMap.has(key)) continue;
        if (mode === 'strict') {
            removedEntries.push({ key, value: cloneJsonSafe(src[key]) });
        } else {
            // Soft mode preserves custom user keys, but still removes keys that were
            // previously part of this Form schema and then removed from the TS source.
            if (prevKnownSet.has(key)) {
                removedEntries.push({ key, value: cloneJsonSafe(src[key]) });
            } else {
                nextData[key] = cloneJsonSafe(src[key]);
            }
        }
    }

    const diskChanged = JSON.stringify(src) !== JSON.stringify(nextData);
    return {
        nextData,
        addedKeys,
        removedEntries,
        diskChanged,
        nextKnownFieldNames: schema.fields.map((f) => f.name),
    };
}
