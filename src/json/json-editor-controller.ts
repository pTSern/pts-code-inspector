import {
    JsonFileFormBinding,
    JsonFormMode,
    JsonFormSchema,
    JsonSchemaField,
    JsonValueKind,
} from '../core/types';
import {
    requestJsonBinding,
    requestJsonSchemas,
    requestSaveJsonBinding,
} from '../inspector/host-bridge';
import {
    bakeObjectFromSchema,
    defaultValueForKind,
    formatPrimitiveForInput,
    getJsonValueKind,
    parsePrimitiveInput,
    reconcileDataWithSchema,
} from './json-model';

export interface JsonBoxEditorCallbacks {
    onChange?: (formattedJson: string) => void;
    onAutoPersistCleanedDisk?: (formattedJson: string) => Promise<void> | void;
    onStatus?: (message: string) => void;
}

interface RemovedPropTombstone {
    key: string;
    value: any;
}

export class JsonBoxEditorController {
    private readonly _container: HTMLElement;
    private readonly _callbacks: JsonBoxEditorCallbacks;

    private _filePath = '';
    private _readonly = false;
    private _rawText = '{}';
    private _parseError: string | null = null;
    private _data: any = {};

    private _schemas: JsonFormSchema[] = [];
    private _binding: JsonFileFormBinding | null = null;
    private _activeSchema: JsonFormSchema | null = null;
    private _removedTombstones: RemovedPropTombstone[] = [];
    private _invalidInputErrors = new Map<string, string>();
    private _loadEpoch = 0;
    private _disposed = false;

    constructor(container: HTMLElement, callbacks: JsonBoxEditorCallbacks = {}) {
        this._container = container;
        this._callbacks = callbacks;
        this._bindGuards();
    }

    public destroy(): void {
        this._disposed = true;
        this._container.innerHTML = '';
    }

    private _bindGuards(): void {
        const stop = (ev: Event) => ev.stopPropagation();
        this._container.addEventListener('keydown', stop, false);
        this._container.addEventListener('keyup', stop, false);
        this._container.addEventListener('keypress', stop, false);
    }

    public async load(content: string, filePath: string, readonly: boolean): Promise<void> {
        const epoch = ++this._loadEpoch;
        this._filePath = filePath;
        this._readonly = readonly;
        this._rawText = content || '{}';
        this._invalidInputErrors.clear();
        this._removedTombstones = [];

        this._parseJsonText(this._rawText);

        try {
            const [schemas, payload] = await Promise.all([
                requestJsonSchemas().catch(() => [] as JsonFormSchema[]),
                requestJsonBinding(filePath).catch(() => ({ binding: null, schema: null })),
            ]);
            if (this._disposed || epoch !== this._loadEpoch) return;
            this._schemas = Array.isArray(schemas) ? schemas : [];
            this._binding = payload?.binding || null;
            this._activeSchema = payload?.schema || null;
        } catch {
            if (this._disposed || epoch !== this._loadEpoch) return;
            this._schemas = [];
            this._binding = null;
            this._activeSchema = null;
        }

        await this._reconcileOnOpen(epoch);
        if (!this._disposed && epoch === this._loadEpoch) {
            this._render();
        }
    }

    private _parseJsonText(text: string): void {
        const trimmed = String(text || '').trim();
        if (!trimmed) {
            this._data = {};
            this._parseError = null;
            return;
        }
        try {
            this._data = JSON.parse(trimmed);
            this._parseError = null;
        } catch (err: any) {
            this._parseError = err?.message || 'Invalid JSON syntax';
        }
    }

    private async _reconcileOnOpen(epoch: number): Promise<void> {
        if (!this._binding || !this._activeSchema || this._parseError) {
            return;
        }
        const rec = reconcileDataWithSchema(
            this._data,
            this._activeSchema,
            this._binding.mode,
            this._binding.knownFieldNames
        );
        this._removedTombstones = rec.removedEntries;

        const nextKnownStr = JSON.stringify(rec.nextKnownFieldNames);
        const prevKnownStr = JSON.stringify(this._binding.knownFieldNames || []);
        if (nextKnownStr !== prevKnownStr) {
            this._binding = {
                ...this._binding,
                knownFieldNames: rec.nextKnownFieldNames,
            };
            void requestSaveJsonBinding(this._filePath, this._binding).catch(() => {});
        }

        if (rec.diskChanged && !this._readonly) {
            this._data = rec.nextData;
            const formatted = this._serializeData();
            this._rawText = formatted;

            if (rec.removedEntries.length > 0 && this._callbacks.onAutoPersistCleanedDisk) {
                await Promise.resolve(this._callbacks.onAutoPersistCleanedDisk(formatted));
                if (!this._disposed && epoch === this._loadEpoch) {
                    const summaryParts: string[] = [];
                    if (rec.addedKeys.length > 0) summaryParts.push(`+${rec.addedKeys.length} added`);
                    summaryParts.push(`-${rec.removedEntries.length} removed from disk`);
                    this._callbacks.onStatus?.(`Form synced (${summaryParts.join(', ')})`);
                }
            } else {
                this._callbacks.onChange?.(formatted);
                if (rec.addedKeys.length > 0) {
                    this._callbacks.onStatus?.(`Form added ${rec.addedKeys.length} new field(s)`);
                }
            }
        }
    }

    private _serializeData(): string {
        return `${JSON.stringify(this._data, null, 2)}\n`;
    }

    private _emitChange(): void {
        if (this._readonly || this._parseError) return;
        const formatted = this._serializeData();
        this._rawText = formatted;
        this._callbacks.onChange?.(formatted);
    }

    private _isStrictActive(): boolean {
        return Boolean(this._binding && this._activeSchema && this._binding.mode === 'strict');
    }

    private _findSchemaFieldAtPath(pathParts: Array<string | number>): JsonSchemaField | undefined {
        if (!this._activeSchema || pathParts.length === 0) return undefined;
        let fields: JsonSchemaField[] | undefined = this._activeSchema.fields;
        let current: JsonSchemaField | undefined;

        for (const seg of pathParts) {
            if (typeof seg === 'number') {
                current = current?.elementSchema;
                fields = current?.fields;
            } else {
                current = fields?.find((f) => f.name === seg);
                fields = current?.fields;
            }
            if (!current) return undefined;
        }
        return current;
    }

    private _getValueAtPath(pathParts: Array<string | number>): any {
        let cur = this._data;
        for (const seg of pathParts) {
            if (cur === null || cur === undefined) return undefined;
            cur = cur[seg as any];
        }
        return cur;
    }

    private _setValueAtPath(pathParts: Array<string | number>, nextVal: any): void {
        if (pathParts.length === 0) {
            this._data = nextVal;
            return;
        }
        const parent = this._getValueAtPath(pathParts.slice(0, -1));
        const leaf = pathParts[pathParts.length - 1];
        if (parent !== null && typeof parent === 'object') {
            parent[leaf as any] = nextVal;
        }
    }

    private _addObjectField(objPath: Array<string | number>): void {
        if (this._readonly) return;
        if (this._isStrictActive()) return;
        const targetObj = objPath.length === 0 ? this._data : this._getValueAtPath(objPath);
        if (!targetObj || typeof targetObj !== 'object' || Array.isArray(targetObj)) return;

        let idx = 1;
        while (Object.prototype.hasOwnProperty.call(targetObj, `field_${idx}`)) {
            idx++;
        }
        targetObj[`field_${idx}`] = 0;
        this._emitChange();
        this._render();
    }

    private _renameObjectKey(objPath: Array<string | number>, oldKey: string, nextKeyRaw: string): void {
        if (this._readonly || this._isStrictActive()) return;
        const nextKey = nextKeyRaw.trim();
        if (!nextKey || nextKey === oldKey) {
            this._render();
            return;
        }
        const targetObj = objPath.length === 0 ? this._data : this._getValueAtPath(objPath);
        if (!targetObj || typeof targetObj !== 'object' || Array.isArray(targetObj)) return;
        if (Object.prototype.hasOwnProperty.call(targetObj, nextKey)) {
            this._callbacks.onStatus?.(`Key "${nextKey}" already exists`);
            this._render();
            return;
        }

        const rebuilt: Record<string, any> = {};
        for (const k of Object.keys(targetObj)) {
            if (k === oldKey) {
                rebuilt[nextKey] = targetObj[k];
            } else {
                rebuilt[k] = targetObj[k];
            }
        }
        this._setValueAtPath(objPath, rebuilt);
        this._emitChange();
        this._render();
    }

    private _deleteObjectKey(objPath: Array<string | number>, key: string): void {
        if (this._readonly || this._isStrictActive()) return;
        const targetObj = objPath.length === 0 ? this._data : this._getValueAtPath(objPath);
        if (!targetObj || typeof targetObj !== 'object' || Array.isArray(targetObj)) return;
        delete targetObj[key];
        this._emitChange();
        this._render();
    }

    private _changeValueKind(valPath: Array<string | number>, nextKind: JsonValueKind): void {
        if (this._readonly || this._isStrictActive()) return;
        const schemaField = this._findSchemaFieldAtPath(valPath);
        const curVal = this._getValueAtPath(valPath);
        const curKind = getJsonValueKind(curVal);
        if (curKind === nextKind) return;

        const nextVal = defaultValueForKind(nextKind, schemaField);
        this._setValueAtPath(valPath, nextVal);
        this._invalidInputErrors.delete(valPath.join('.'));
        this._emitChange();
        this._render();
    }

    private _addArrayItem(arrPath: Array<string | number>): void {
        if (this._readonly) return;
        const arr = this._getValueAtPath(arrPath);
        if (!Array.isArray(arr)) return;
        const schemaField = this._findSchemaFieldAtPath(arrPath);
        const elemSchema = schemaField?.elementSchema;

        let newItem: any = 0;
        if (elemSchema) {
            newItem = defaultValueForKind(elemSchema.kind, elemSchema);
        } else if (arr.length > 0) {
            const sample = arr[arr.length - 1];
            const kind = getJsonValueKind(sample);
            newItem = kind === 'primitive' ? (typeof sample === 'string' ? '' : 0) : defaultValueForKind(kind);
        }
        arr.push(newItem);
        this._emitChange();
        this._render();
    }

    private _removeArrayItem(arrPath: Array<string | number>, index: number): void {
        if (this._readonly) return;
        const arr = this._getValueAtPath(arrPath);
        if (!Array.isArray(arr) || index < 0 || index >= arr.length) return;
        arr.splice(index, 1);
        this._emitChange();
        this._render();
    }

    private async _selectFormSchema(schemaId: string): Promise<void> {
        if (this._readonly || !this._filePath) return;

        if (!schemaId) {
            const res = await requestSaveJsonBinding(this._filePath, null).catch(() => ({
                binding: null,
                schema: null,
            }));
            this._binding = res.binding;
            this._activeSchema = res.schema;
            this._removedTombstones = [];
            this._render();
            return;
        }

        const chosen = this._schemas.find((s) => s.id === schemaId);
        if (!chosen) return;

        const mode: JsonFormMode = this._binding?.mode || 'strict';
        const nextBinding: JsonFileFormBinding = {
            typeId: chosen.id,
            typeName: chosen.name,
            sourceFile: chosen.sourceFile,
            mode,
            knownFieldNames: chosen.fields.map((f) => f.name),
        };

        const saved = await requestSaveJsonBinding(this._filePath, nextBinding).catch(() => ({
            binding: nextBinding,
            schema: chosen,
        }));
        this._binding = saved.binding || nextBinding;
        this._activeSchema = saved.schema || chosen;

        // Pre-bake object to match selected Interface/Class shape
        const baked = bakeObjectFromSchema(this._activeSchema, this._data);
        const prevObj = this._data && typeof this._data === 'object' && !Array.isArray(this._data) ? this._data : {};
        const activeKeySet = new Set(this._activeSchema.fields.map((f) => f.name));
        this._removedTombstones = Object.keys(prevObj)
            .filter((k) => !activeKeySet.has(k))
            .map((k) => ({ key: k, value: prevObj[k] }));

        this._data = baked;
        this._invalidInputErrors.clear();
        this._emitChange();
        this._callbacks.onStatus?.(`Form applied: ${this._activeSchema.name} (${this._binding.mode})`);
        this._render();
    }

    private async _setFormMode(mode: JsonFormMode): Promise<void> {
        if (!this._binding || this._binding.mode === mode) return;
        const nextBinding: JsonFileFormBinding = {
            ...this._binding,
            mode,
        };
        const saved = await requestSaveJsonBinding(this._filePath, nextBinding).catch(() => ({
            binding: nextBinding,
            schema: this._activeSchema,
        }));
        this._binding = saved.binding || nextBinding;
        this._activeSchema = saved.schema || this._activeSchema;

        if (this._activeSchema) {
            const rec = reconcileDataWithSchema(
                this._data,
                this._activeSchema,
                mode,
                this._binding.knownFieldNames
            );
            this._removedTombstones = rec.removedEntries;
            if (rec.diskChanged && !this._readonly) {
                this._data = rec.nextData;
                this._emitChange();
            }
        }
        this._render();
    }

    private async _refreshSchemasFromDisk(): Promise<void> {
        const epoch = this._loadEpoch;
        try {
            const [schemas, payload] = await Promise.all([
                requestJsonSchemas(),
                requestJsonBinding(this._filePath),
            ]);
            if (this._disposed || epoch !== this._loadEpoch) return;
            this._schemas = Array.isArray(schemas) ? schemas : [];
            if (payload?.binding) {
                this._binding = payload.binding;
                this._activeSchema = payload.schema;
                await this._reconcileOnOpen(epoch);
            }
            this._render();
            this._callbacks.onStatus?.(`Scanned ${this._schemas.length} TS Form schema(s)`);
        } catch {
            this._callbacks.onStatus?.('Failed to refresh TS schemas');
        }
    }

    private _render(): void {
        this._container.innerHTML = '';

        // 1. Top Toolbar
        const bar = document.createElement('div');
        bar.className = 'pts-json-bar';

        const leftGroup = document.createElement('div');
        leftGroup.className = 'pts-json-bar-group';

        const rootIsObject =
            !this._parseError &&
            this._data !== null &&
            typeof this._data === 'object' &&
            !Array.isArray(this._data);
        const strict = this._isStrictActive();

        const addRootBtn = document.createElement('button');
        addRootBtn.type = 'button';
        addRootBtn.className = 'pts-json-btn add';
        addRootBtn.textContent = '+ Field';
        addRootBtn.disabled = this._readonly || Boolean(this._parseError) || !rootIsObject || strict;
        addRootBtn.title = strict
            ? 'Locked in Strict Form mode — switch to Soft mode to add fields outside schema'
            : 'Add a new field to the root object';
        addRootBtn.addEventListener('click', () => this._addObjectField([]));
        leftGroup.appendChild(addRootBtn);

        if (this._binding && this._activeSchema) {
            const badge = document.createElement('span');
            badge.className = 'pts-ts-hint';
            badge.textContent = `Form: ${this._activeSchema.name}`;
            badge.title = `${this._activeSchema.kind} ${this._activeSchema.name} (${this._activeSchema.sourceFile})`;
            leftGroup.appendChild(badge);
        }

        const rightGroup = document.createElement('div');
        rightGroup.className = 'pts-json-bar-group';

        // Form Interface / Class Enum selector
        const formWrap = document.createElement('div');
        formWrap.className = 'pts-json-form-wrap';
        const formLbl = document.createElement('span');
        formLbl.className = 'pts-json-form-label';
        formLbl.textContent = 'Form';

        const formSel = document.createElement('select');
        formSel.className = 'pts-json-form-select';
        formSel.disabled = this._readonly || Boolean(this._parseError);

        const freeOpt = document.createElement('option');
        freeOpt.value = '';
        freeOpt.textContent = '(None — Free JSON)';
        formSel.appendChild(freeOpt);

        const ifaces = this._schemas.filter((s) => s.kind === 'interface');
        const classes = this._schemas.filter((s) => s.kind === 'class');

        const addOptGroup = (label: string, items: JsonFormSchema[]) => {
            if (items.length === 0) return;
            const grp = document.createElement('optgroup');
            grp.label = label;
            for (const item of items) {
                const opt = document.createElement('option');
                opt.value = item.id;
                const fileBase = item.sourceFile.split(/[\\/]/).pop() || item.sourceFile;
                opt.textContent = `${item.name} (${fileBase})`;
                grp.appendChild(opt);
            }
            formSel.appendChild(grp);
        };
        addOptGroup('Interfaces', ifaces);
        addOptGroup('Classes (Public Props)', classes);

        formSel.value = this._binding?.typeId || '';
        formSel.addEventListener('change', () => {
            void this._selectFormSchema(formSel.value);
        });

        formWrap.appendChild(formLbl);
        formWrap.appendChild(formSel);
        rightGroup.appendChild(formWrap);

        const refreshBtn = document.createElement('button');
        refreshBtn.type = 'button';
        refreshBtn.className = 'pts-json-btn';
        refreshBtn.textContent = '↻';
        refreshBtn.title = 'Re-scan workspace TS Interfaces & Classes';
        refreshBtn.addEventListener('click', () => {
            void this._refreshSchemasFromDisk();
        });
        rightGroup.appendChild(refreshBtn);

        if (this._binding && this._activeSchema) {
            const modeSeg = document.createElement('div');
            modeSeg.className = 'pts-json-mode-seg';
            modeSeg.title = 'Strict: lock schema keys/types | Soft: allow adding/renaming/changing fields';

            for (const m of ['strict', 'soft'] as JsonFormMode[]) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `pts-json-mode-btn${this._binding.mode === m ? ' active' : ''}`;
                btn.dataset.formMode = m;
                btn.textContent = m === 'strict' ? 'Strict' : 'Soft';
                btn.addEventListener('click', () => {
                    void this._setFormMode(m);
                });
                modeSeg.appendChild(btn);
            }
            rightGroup.appendChild(modeSeg);
        }

        bar.appendChild(leftGroup);
        bar.appendChild(rightGroup);
        this._container.appendChild(bar);

        // 2. Banner for parse errors or missing TS schema
        if (this._parseError) {
            const errBanner = document.createElement('div');
            errBanner.className = 'pts-json-banner visible error';
            errBanner.textContent = `JSON Parse Error: ${this._parseError} — Switch to Code view to fix syntax.`;
            this._container.appendChild(errBanner);
            return;
        }

        if (this._binding && !this._activeSchema) {
            const warnBanner = document.createElement('div');
            warnBanner.className = 'pts-json-banner visible';
            warnBanner.textContent = `Attached Form "${this._binding.typeName}" was not found in workspace .ts files. Select another Form or switch to Free JSON.`;
            this._container.appendChild(warnBanner);
        }

        // 3. Visual Box Canvas
        const canvas = document.createElement('div');
        canvas.className = 'pts-json-canvas';

        if (rootIsObject) {
            canvas.appendChild(this._renderObjectBox(this._data, [], 0, true));
        } else if (Array.isArray(this._data)) {
            canvas.appendChild(this._renderArrayBox(this._data, []));
        } else {
            canvas.appendChild(this._renderPrimitiveBox(this._data, [], undefined));
        }

        this._container.appendChild(canvas);
    }

    private _renderObjectBox(
        obj: Record<string, any>,
        pathParts: Array<string | number>,
        depth: number,
        isRoot: boolean
    ): HTMLElement {
        const box = document.createElement('div');
        box.className = isRoot ? 'pts-jbox-root-list' : 'pts-jbox-object depth-nested';

        const strict = this._isStrictActive();
        const schemaField = isRoot ? undefined : this._findSchemaFieldAtPath(pathParts);
        const strictFieldsLocked =
            strict &&
            (isRoot || (schemaField && Array.isArray(schemaField.fields) && schemaField.fields.length > 0));

        if (!isRoot) {
            const head = document.createElement('div');
            head.className = 'pts-jbox-obj-head';
            const tag = document.createElement('span');
            tag.className = 'pts-jbox-obj-tag';
            tag.textContent = schemaField?.tsType ? `Object (${schemaField.tsType})` : 'Object';
            head.appendChild(tag);

            if (!strictFieldsLocked && !this._readonly) {
                const addBtn = document.createElement('button');
                addBtn.type = 'button';
                addBtn.className = 'pts-json-btn add';
                addBtn.textContent = '+ Field';
                addBtn.addEventListener('click', () => this._addObjectField(pathParts));
                head.appendChild(addBtn);
            }
            box.appendChild(head);
        }

        const keys = Object.keys(obj);
        if (keys.length === 0 && (!isRoot || this._removedTombstones.length === 0)) {
            const emptyMsg = document.createElement('div');
            emptyMsg.className = 'pts-ts-hint';
            emptyMsg.textContent = '(empty object)';
            box.appendChild(emptyMsg);
        }

        for (const key of keys) {
            const fieldPath = [...pathParts, key];
            const val = obj[key];
            const fieldSchema = this._findSchemaFieldAtPath(fieldPath);
            box.appendChild(this._renderKeyValueRow(key, val, pathParts, fieldPath, fieldSchema));
        }

        if (isRoot && this._removedTombstones.length > 0) {
            for (const rem of this._removedTombstones) {
                box.appendChild(this._renderRemovedRow(rem));
            }
        }

        return box;
    }

    private _renderKeyValueRow(
        key: string,
        val: any,
        parentObjPath: Array<string | number>,
        fieldPath: Array<string | number>,
        fieldSchema?: JsonSchemaField
    ): HTMLElement {
        const strict = this._isStrictActive();
        const lockKey = this._readonly || strict;
        const valKind = getJsonValueKind(val);

        const row = document.createElement('div');
        row.className = `pts-jbox-field-card pts-jbox-row ${valKind === 'primitive' ? 'is-primitive' : 'is-nested'}`;

        // Row 2 Col 1: Green Key Box
        const keyBox = document.createElement('div');
        keyBox.className = `pts-jbox-key${lockKey ? ' locked' : ''}`;
        keyBox.title = fieldSchema ? `${key}: ${fieldSchema.tsType}` : key;

        const keyInput = document.createElement('input');
        keyInput.type = 'text';
        keyInput.className = 'pts-jbox-key-input';
        keyInput.value = key;
        keyInput.readOnly = lockKey;
        keyInput.addEventListener('change', () => {
            this._renameObjectKey(parentObjPath, key, keyInput.value);
        });
        keyInput.addEventListener('keydown', (ev: KeyboardEvent) => {
            if (ev.key === 'Enter' || ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                keyInput.blur();
            }
        });
        keyBox.appendChild(keyInput);
        row.appendChild(keyBox);

        // Row 2 Col 2: Connector Wire aligned with Key Box and Value Box
        const wire = document.createElement('div');
        wire.className = `pts-jbox-wire${valKind === 'object' ? ' nested' : ''}`;
        row.appendChild(wire);

        // Row 1 Col 3: Type + Delete controls centered directly above Value Box
        const ctrlRow = document.createElement('div');
        ctrlRow.className = 'pts-jbox-val-controls';

        const typeSel = document.createElement('select');
        typeSel.className = 'pts-jbox-type-sel';
        typeSel.disabled = this._readonly || strict;
        for (const optDef of [
            ['primitive', 'Primitive'],
            ['object', 'Object'],
            ['array', 'Array'],
        ] as const) {
            const opt = document.createElement('option');
            opt.value = optDef[0];
            opt.textContent = optDef[1];
            typeSel.appendChild(opt);
        }
        typeSel.value = valKind;
        typeSel.addEventListener('change', () => {
            this._changeValueKind(fieldPath, typeSel.value as JsonValueKind);
        });
        ctrlRow.appendChild(typeSel);

        if (fieldSchema?.tsType) {
            const tsHint = document.createElement('span');
            tsHint.className = 'pts-ts-hint';
            tsHint.textContent = fieldSchema.tsType;
            tsHint.title = `${fieldSchema.name}: ${fieldSchema.tsType}`;
            ctrlRow.appendChild(tsHint);
        }

        if (!strict && !this._readonly) {
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'pts-jbox-del-btn';
            delBtn.title = `Remove field "${key}"`;
            delBtn.textContent = '×';
            delBtn.addEventListener('click', () => this._deleteObjectKey(parentObjPath, key));
            ctrlRow.appendChild(delBtn);
        }

        row.appendChild(ctrlRow);

        // Row 2 Col 3: Value Box aligned horizontally with Key Box + Wire
        const valSlot = document.createElement('div');
        valSlot.className = 'pts-jbox-val-slot';
        if (valKind === 'object') {
            valSlot.appendChild(this._renderObjectBox(val, fieldPath, fieldPath.length, false));
        } else if (valKind === 'array') {
            valSlot.appendChild(this._renderArrayBox(val, fieldPath));
        } else {
            valSlot.appendChild(this._renderPrimitiveBox(val, fieldPath, fieldSchema));
        }

        row.appendChild(valSlot);
        return row;
    }

    private _renderPrimitiveBox(
        val: any,
        valPath: Array<string | number>,
        fieldSchema?: JsonSchemaField
    ): HTMLElement {
        const pathKey = valPath.join('.');
        const existingErr = this._invalidInputErrors.get(pathKey);

        const box = document.createElement('div');
        box.className = `pts-jbox-primitive${existingErr ? ' has-error' : ''}`;

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'pts-jbox-prim-input';
        input.value = formatPrimitiveForInput(val);
        input.readOnly = this._readonly;
        input.title = 'Use "text" or \'text\' for string, or enter a number / true / false / null';

        const kindTag = document.createElement('span');
        kindTag.className = 'pts-jbox-prim-kind';
        kindTag.textContent = val === null ? 'null' : typeof val === 'string' ? 'str' : typeof val === 'boolean' ? 'bool' : 'num';

        const setErrorBadge = (msg: string | null) => {
            const old = box.querySelector('.pts-jbox-err-badge');
            if (old) old.remove();
            if (msg) {
                box.classList.add('has-error');
                const badge = document.createElement('span');
                badge.className = 'pts-jbox-err-badge';
                badge.textContent = '!';
                badge.title = msg;
                box.appendChild(badge);
            } else {
                box.classList.remove('has-error');
            }
        };

        if (existingErr) {
            setErrorBadge(existingErr);
        }

        input.addEventListener('input', () => {
            if (this._readonly) return;
            const parsed = parsePrimitiveInput(input.value);
            if (!parsed.ok) {
                this._invalidInputErrors.set(pathKey, parsed.error);
                setErrorBadge(parsed.error);
                return;
            }
            if (
                this._isStrictActive() &&
                fieldSchema?.primitiveHint &&
                fieldSchema.primitiveHint !== 'any' &&
                parsed.detectedType !== fieldSchema.primitiveHint
            ) {
                const typeErr = `Strict mode expects ${fieldSchema.primitiveHint} (${fieldSchema.tsType}), got ${parsed.detectedType}`;
                this._invalidInputErrors.set(pathKey, typeErr);
                setErrorBadge(typeErr);
                return;
            }
            this._invalidInputErrors.delete(pathKey);
            setErrorBadge(null);
            kindTag.textContent =
                parsed.detectedType === 'string'
                    ? 'str'
                    : parsed.detectedType === 'boolean'
                      ? 'bool'
                      : parsed.detectedType === 'null'
                        ? 'null'
                        : 'num';
            this._setValueAtPath(valPath, parsed.value);
            this._emitChange();
        });
        input.addEventListener('keydown', (ev: KeyboardEvent) => {
            if (ev.key === 'Enter' || ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                input.blur();
            }
        });

        box.appendChild(input);
        box.appendChild(kindTag);
        return box;
    }

    private _renderArrayBox(arr: any[], arrPath: Array<string | number>): HTMLElement {
        const box = document.createElement('div');
        box.className = 'pts-jbox-array';

        const strict = this._isStrictActive();
        const arrSchema = this._findSchemaFieldAtPath(arrPath);
        const elemSchema = arrSchema?.elementSchema;

        arr.forEach((item, index) => {
            const itemPath = [...arrPath, index];
            const itemKind = getJsonValueKind(item);
            const isComplex = itemKind === 'object' || itemKind === 'array';
            const pill = document.createElement('div');
            pill.className = `pts-jbox-arr-item ${index % 2 === 0 ? 'is-even' : 'is-odd'}${isComplex ? ' is-complex' : ''}`;

            const attachControls = (target: HTMLElement) => {
                if (!strict) {
                    const typeSel = document.createElement('select');
                    typeSel.className = 'pts-jbox-type-sel';
                    typeSel.disabled = this._readonly;
                    for (const optDef of [
                        ['primitive', 'Prim'],
                        ['object', 'Obj'],
                        ['array', 'Arr'],
                    ] as const) {
                        const o = document.createElement('option');
                        o.value = optDef[0];
                        o.textContent = optDef[1];
                        typeSel.appendChild(o);
                    }
                    typeSel.value = itemKind;
                    typeSel.addEventListener('change', () => {
                        this._changeValueKind(itemPath, typeSel.value as JsonValueKind);
                    });
                    target.appendChild(typeSel);
                }

                if (!this._readonly) {
                    const del = document.createElement('button');
                    del.type = 'button';
                    del.className = 'pts-jbox-del-btn';
                    del.textContent = '×';
                    del.title = 'Remove array item';
                    del.addEventListener('click', () => this._removeArrayItem(arrPath, index));
                    target.appendChild(del);
                }
            };

            if (itemKind === 'primitive') {
                const pathKey = itemPath.join('.');
                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'pts-jbox-prim-input';
                input.value = formatPrimitiveForInput(item);
                input.readOnly = this._readonly;

                const updateArrErr = (msg: string | null) => {
                    const old = pill.querySelector('.pts-jbox-err-badge');
                    if (old) old.remove();
                    if (msg) {
                        pill.classList.add('has-error');
                        const b = document.createElement('span');
                        b.className = 'pts-jbox-err-badge';
                        b.textContent = '!';
                        b.title = msg;
                        pill.appendChild(b);
                    } else {
                        pill.classList.remove('has-error');
                    }
                };

                const prevErr = this._invalidInputErrors.get(pathKey);
                if (prevErr) updateArrErr(prevErr);

                input.addEventListener('input', () => {
                    if (this._readonly) return;
                    const parsed = parsePrimitiveInput(input.value);
                    if (!parsed.ok) {
                        this._invalidInputErrors.set(pathKey, parsed.error);
                        updateArrErr(parsed.error);
                        return;
                    }
                    if (
                        strict &&
                        elemSchema?.primitiveHint &&
                        elemSchema.primitiveHint !== 'any' &&
                        parsed.detectedType !== elemSchema.primitiveHint
                    ) {
                        const typeErr = `Strict mode expects ${elemSchema.primitiveHint}, got ${parsed.detectedType}`;
                        this._invalidInputErrors.set(pathKey, typeErr);
                        updateArrErr(typeErr);
                        return;
                    }
                    this._invalidInputErrors.delete(pathKey);
                    updateArrErr(null);
                    this._setValueAtPath(itemPath, parsed.value);
                    this._emitChange();
                });
                input.addEventListener('keydown', (ev: KeyboardEvent) => {
                    if (ev.key === 'Enter' || ev.key === 'Escape') {
                        ev.preventDefault();
                        ev.stopPropagation();
                        input.blur();
                    }
                });

                pill.appendChild(input);
                attachControls(pill);
            } else {
                const head = document.createElement('div');
                head.className = 'pts-jbox-arr-item-head';

                const idxBadge = document.createElement('span');
                idxBadge.className = 'pts-jbox-arr-idx';
                idxBadge.textContent = `#${index}`;
                head.appendChild(idxBadge);

                const ctrls = document.createElement('div');
                ctrls.className = 'pts-jbox-arr-controls';
                attachControls(ctrls);
                head.appendChild(ctrls);
                pill.appendChild(head);

                const body = document.createElement('div');
                body.className = 'pts-jbox-arr-complex-body';
                if (itemKind === 'object') {
                    body.appendChild(this._renderObjectBox(item, itemPath, itemPath.length, false));
                } else {
                    body.appendChild(this._renderArrayBox(item, itemPath));
                }
                pill.appendChild(body);
            }

            box.appendChild(pill);
        });

        if (!this._readonly) {
            const foot = document.createElement('div');
            foot.className = 'pts-jbox-arr-foot';
            const addBtn = document.createElement('button');
            addBtn.type = 'button';
            addBtn.className = 'pts-jbox-arr-add';
            addBtn.textContent = '+ Item';
            addBtn.addEventListener('click', () => this._addArrayItem(arrPath));
            foot.appendChild(addBtn);
            box.appendChild(foot);
        }

        return box;
    }

    private _renderRemovedRow(rem: RemovedPropTombstone): HTMLElement {
        const row = document.createElement('div');
        row.className = 'pts-jbox-field-card pts-jbox-row is-removed';
        row.title = `Property "${rem.key}" was removed from TS schema "${this._activeSchema?.name || ''}" and stripped from disk`;

        const keyBox = document.createElement('div');
        keyBox.className = 'pts-jbox-key';
        const keyLbl = document.createElement('span');
        keyLbl.className = 'pts-jbox-removed-label';
        keyLbl.textContent = rem.key;
        keyBox.appendChild(keyLbl);
        row.appendChild(keyBox);

        const wire = document.createElement('div');
        wire.className = 'pts-jbox-wire';
        row.appendChild(wire);

        const valBox = document.createElement('div');
        valBox.className = 'pts-jbox-primitive';
        const valLbl = document.createElement('span');
        valLbl.className = 'pts-jbox-removed-label';
        valLbl.textContent =
            typeof rem.value === 'object' ? JSON.stringify(rem.value) : formatPrimitiveForInput(rem.value);
        valBox.appendChild(valLbl);
        row.appendChild(valBox);

        // Diagonal red slash across Key -> Wire -> Value (matching json_removed_prop.jpg)
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'pts-jbox-slash');
        svg.setAttribute('viewBox', '0 0 100 100');
        svg.setAttribute('preserveAspectRatio', 'none');
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', '0');
        line.setAttribute('y1', '8');
        line.setAttribute('x2', '100');
        line.setAttribute('y2', '92');
        line.setAttribute('stroke', '#e53935');
        line.setAttribute('stroke-width', '5');
        svg.appendChild(line);
        row.appendChild(svg);

        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'pts-jbox-del-btn pts-jbox-dismiss-removed';
        dismissBtn.textContent = '×';
        dismissBtn.title = 'Dismiss removed field indicator';
        dismissBtn.addEventListener('click', () => {
            this._removedTombstones = this._removedTombstones.filter((r) => r !== rem);
            this._render();
        });
        row.appendChild(dismissBtn);

        return row;
    }
}
