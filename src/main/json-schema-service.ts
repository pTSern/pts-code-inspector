import * as fs from 'fs';
import * as path from 'path';
import {
    JsonBindingPayload,
    JsonFileFormBinding,
    JsonFormSchema,
    JsonPrimitiveHint,
    JsonSchemaField,
} from '../core/types';
import { resolveTypeScriptModule } from './ts-service';

interface ParsedDeclEntry {
    id: string;
    name: string;
    kind: 'interface' | 'class' | 'type-alias';
    sourceFile: string;
    relFile: string;
    node: any;
    sf: any;
}

interface ParsedEnumEntry {
    name: string;
    hint: JsonPrimitiveHint;
    defaultValue: string | number;
}

function collectTsFilesRecursive(dirPath: string, out: string[]): void {
    if (!fs.existsSync(dirPath)) return;
    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
        return;
    }
    for (const ent of entries) {
        if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === 'dist') {
            continue;
        }
        const full = path.join(dirPath, ent.name);
        if (ent.isDirectory()) {
            collectTsFilesRecursive(full, out);
        } else if (ent.isFile() && /\.(tsx?)$/i.test(ent.name) && !/\.d\.ts$/i.test(ent.name)) {
            out.push(full);
        }
    }
}

function getBindingStorePath(projectRoot: string): string {
    if (projectRoot && fs.existsSync(path.join(projectRoot, 'settings'))) {
        return path.join(projectRoot, 'settings', 'pts-json-schemas.json');
    }
    return path.join(projectRoot, '.pts-json-schemas.json');
}

function normalizeBindingKey(projectRoot: string, filePath: string): string {
    if (!filePath) return '';
    try {
        return path.relative(path.resolve(projectRoot), path.resolve(filePath)).replace(/\\/g, '/');
    } catch {
        return filePath.replace(/\\/g, '/');
    }
}

export class JsonSchemaService {
    public listSchemas(projectRoot: string): JsonFormSchema[] {
        const ts = resolveTypeScriptModule(projectRoot);
        if (!ts || !projectRoot) return [];

        const scanRoots: string[] = [];
        const assetsDir = path.join(projectRoot, 'assets');
        if (fs.existsSync(assetsDir)) {
            scanRoots.push(assetsDir);
        } else {
            const srcDir = path.join(projectRoot, 'src');
            if (fs.existsSync(srcDir)) scanRoots.push(srcDir);
        }

        const tsFiles: string[] = [];
        for (const root of scanRoots) {
            collectTsFilesRecursive(root, tsFiles);
        }

        const declById = new Map<string, ParsedDeclEntry>();
        const declByName = new Map<string, ParsedDeclEntry[]>();
        const enums = new Map<string, ParsedEnumEntry>();

        for (const filePath of tsFiles.slice(0, 600)) {
            let sourceText = '';
            try {
                sourceText = fs.readFileSync(filePath, 'utf-8');
            } catch {
                continue;
            }
            const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
            const relFile = path.relative(projectRoot, filePath).replace(/\\/g, '/');

            const registerDecl = (name: string, kind: ParsedDeclEntry['kind'], node: any) => {
                if (!name) return;
                const id = `${relFile}#${name}`;
                const entry: ParsedDeclEntry = { id, name, kind, sourceFile: filePath, relFile, node, sf };
                declById.set(id, entry);
                const list = declByName.get(name) || [];
                list.push(entry);
                declByName.set(name, list);
            };

            const visit = (node: any) => {
                if (ts.isInterfaceDeclaration(node) && node.name?.text) {
                    registerDecl(node.name.text, 'interface', node);
                } else if (ts.isClassDeclaration(node) && node.name?.text) {
                    registerDecl(node.name.text, 'class', node);
                } else if (ts.isTypeAliasDeclaration(node) && node.name?.text && ts.isTypeLiteralNode(node.type)) {
                    registerDecl(node.name.text, 'type-alias', node);
                } else if (ts.isEnumDeclaration(node) && node.name?.text) {
                    let hint: JsonPrimitiveHint = 'number';
                    let defVal: string | number = 0;
                    const firstMember = node.members?.[0];
                    if (firstMember?.initializer) {
                        if (ts.isStringLiteral(firstMember.initializer)) {
                            hint = 'string';
                            defVal = firstMember.initializer.text;
                        } else if (ts.isNumericLiteral(firstMember.initializer)) {
                            defVal = Number(firstMember.initializer.text) || 0;
                        }
                    }
                    enums.set(node.name.text, { name: node.name.text, hint, defaultValue: defVal });
                }
                ts.forEachChild(node, visit);
            };
            visit(sf);
        }

        const resolver = new SchemaFieldResolver(ts, declById, declByName, enums);
        const schemas: JsonFormSchema[] = [];

        for (const entry of declById.values()) {
            const fields = resolver.resolveDeclFields(entry, new Set([entry.id]), 0);
            schemas.push({
                id: entry.id,
                name: entry.name,
                kind: entry.kind === 'class' ? 'class' : 'interface',
                sourceFile: entry.relFile,
                fields,
            });
        }

        schemas.sort((a, b) => a.name.localeCompare(b.name) || a.sourceFile.localeCompare(b.sourceFile));
        return schemas;
    }

    public getBindingAndSchema(projectRoot: string, filePath: string): JsonBindingPayload {
        const key = normalizeBindingKey(projectRoot, filePath);
        const store = this._loadStore(projectRoot);
        const binding = key && store[key] ? store[key] : null;
        if (!binding) {
            return { binding: null, schema: null };
        }
        const schemas = this.listSchemas(projectRoot);
        const schema =
            schemas.find((s) => s.id === binding.typeId) ||
            schemas.find((s) => s.name === binding.typeName) ||
            null;
        return { binding, schema };
    }

    public saveBinding(
        projectRoot: string,
        filePath: string,
        binding: JsonFileFormBinding | null
    ): JsonBindingPayload {
        const key = normalizeBindingKey(projectRoot, filePath);
        if (!key) return { binding: null, schema: null };
        const store = this._loadStore(projectRoot);
        if (!binding || !binding.typeId) {
            delete store[key];
        } else {
            store[key] = {
                typeId: String(binding.typeId),
                typeName: String(binding.typeName || ''),
                sourceFile: String(binding.sourceFile || ''),
                mode: binding.mode === 'soft' ? 'soft' : 'strict',
                knownFieldNames: Array.isArray(binding.knownFieldNames)
                    ? binding.knownFieldNames.map(String)
                    : undefined,
            };
        }
        this._saveStore(projectRoot, store);
        return this.getBindingAndSchema(projectRoot, filePath);
    }

    private _loadStore(projectRoot: string): Record<string, JsonFileFormBinding> {
        const storePath = getBindingStorePath(projectRoot);
        try {
            if (fs.existsSync(storePath)) {
                const raw = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
                if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
                    return raw;
                }
            }
        } catch {
            // Ignore malformed binding store.
        }
        return {};
    }

    private _saveStore(projectRoot: string, store: Record<string, JsonFileFormBinding>): void {
        const storePath = getBindingStorePath(projectRoot);
        try {
            const dir = path.dirname(storePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(storePath, JSON.stringify(store, null, 2), 'utf-8');
        } catch (err) {
            console.warn('[pts-code-inspector] Failed to save JSON schema binding:', err);
        }
    }
}

class SchemaFieldResolver {
    private readonly _ts: any;
    private readonly _declById: Map<string, ParsedDeclEntry>;
    private readonly _declByName: Map<string, ParsedDeclEntry[]>;
    private readonly _enums: Map<string, ParsedEnumEntry>;

    constructor(
        ts: any,
        declById: Map<string, ParsedDeclEntry>,
        declByName: Map<string, ParsedDeclEntry[]>,
        enums: Map<string, ParsedEnumEntry>
    ) {
        this._ts = ts;
        this._declById = declById;
        this._declByName = declByName;
        this._enums = enums;
    }

    public resolveDeclFields(entry: ParsedDeclEntry, visited: Set<string>, depth: number): JsonSchemaField[] {
        const ts = this._ts;
        const fields: JsonSchemaField[] = [];
        const seenNames = new Set<string>();

        const pushField = (f: JsonSchemaField | null) => {
            if (!f || !f.name || seenNames.has(f.name)) return;
            seenNames.add(f.name);
            fields.push(f);
        };

        // Inherit fields from `extends` heritage clauses
        if ((ts.isInterfaceDeclaration(entry.node) || ts.isClassDeclaration(entry.node)) && entry.node.heritageClauses) {
            for (const clause of entry.node.heritageClauses) {
                for (const hType of clause.types || []) {
                    const baseName = hType.expression?.getText?.(entry.sf);
                    if (!baseName) continue;
                    const baseDecl = this._lookupDecl(baseName, entry.relFile);
                    if (baseDecl && !visited.has(baseDecl.id) && depth < 4) {
                        const nextVisited = new Set(visited);
                        nextVisited.add(baseDecl.id);
                        for (const sub of this.resolveDeclFields(baseDecl, nextVisited, depth + 1)) {
                            pushField(sub);
                        }
                    }
                }
            }
        }

        if (ts.isInterfaceDeclaration(entry.node)) {
            for (const member of entry.node.members || []) {
                if (ts.isPropertySignature(member)) {
                    pushField(this._fromPropertyMember(member, entry, visited, depth));
                }
            }
        } else if (ts.isTypeAliasDeclaration(entry.node) && ts.isTypeLiteralNode(entry.node.type)) {
            for (const member of entry.node.type.members || []) {
                if (ts.isPropertySignature(member)) {
                    pushField(this._fromPropertyMember(member, entry, visited, depth));
                }
            }
        } else if (ts.isClassDeclaration(entry.node)) {
            for (const member of entry.node.members || []) {
                if (ts.isPropertyDeclaration(member)) {
                    if (this._isNonPublicOrStatic(member)) continue;
                    pushField(this._fromPropertyMember(member, entry, visited, depth));
                } else if (ts.isConstructorDeclaration(member)) {
                    for (const param of member.parameters || []) {
                        if (this._hasPublicParamModifier(param)) {
                            pushField(this._fromPropertyMember(param, entry, visited, depth));
                        }
                    }
                }
            }
        }

        return fields;
    }

    private _hasModifier(node: any, kind: number): boolean {
        const mods = node.modifiers || [];
        return mods.some((m: any) => m.kind === kind);
    }

    private _isNonPublicOrStatic(member: any): boolean {
        const ts = this._ts;
        if (member.name && ts.isPrivateIdentifier(member.name)) return true;
        if (this._hasModifier(member, ts.SyntaxKind.PrivateKeyword)) return true;
        if (this._hasModifier(member, ts.SyntaxKind.ProtectedKeyword)) return true;
        if (this._hasModifier(member, ts.SyntaxKind.StaticKeyword)) return true;
        return false;
    }

    private _hasPublicParamModifier(param: any): boolean {
        const ts = this._ts;
        if (this._hasModifier(param, ts.SyntaxKind.PrivateKeyword)) return false;
        if (this._hasModifier(param, ts.SyntaxKind.ProtectedKeyword)) return false;
        return (
            this._hasModifier(param, ts.SyntaxKind.PublicKeyword) ||
            this._hasModifier(param, ts.SyntaxKind.ReadonlyKeyword)
        );
    }

    private _fromPropertyMember(
        member: any,
        owner: ParsedDeclEntry,
        visited: Set<string>,
        depth: number
    ): JsonSchemaField | null {
        const ts = this._ts;
        const rawName = member.name;
        if (!rawName) return null;
        let propName = '';
        if (ts.isIdentifier(rawName) || ts.isStringLiteral(rawName) || ts.isNumericLiteral(rawName)) {
            propName = rawName.text;
        } else {
            return null;
        }
        if (!propName) return null;

        const optional = Boolean(member.questionToken);
        const tsTypeStr = member.type ? member.type.getText(owner.sf).trim() : 'any';
        const resolved = member.type
            ? this._resolveTypeNode(member.type, owner, visited, depth)
            : this._inferFromInitializer(member.initializer);

        const initVal = this._extractLiteralInitializer(member.initializer);
        if (initVal !== undefined) {
            if (resolved.kind === 'primitive' && (initVal === null || typeof initVal !== 'object')) {
                resolved.defaultValue = initVal;
                if (typeof initVal === 'string') resolved.primitiveHint = 'string';
                else if (typeof initVal === 'number') resolved.primitiveHint = 'number';
                else if (typeof initVal === 'boolean') resolved.primitiveHint = 'boolean';
            } else if (resolved.kind === 'object' && initVal && typeof initVal === 'object' && !Array.isArray(initVal)) {
                resolved.defaultValue = {
                    ...(resolved.defaultValue && typeof resolved.defaultValue === 'object' ? resolved.defaultValue : {}),
                    ...initVal,
                };
            } else if (resolved.kind === 'array' && Array.isArray(initVal)) {
                resolved.defaultValue = initVal;
            }
        }

        return {
            name: propName,
            kind: resolved.kind,
            primitiveHint: resolved.primitiveHint,
            tsType: tsTypeStr,
            optional,
            defaultValue: resolved.defaultValue,
            fields: resolved.fields,
            elementSchema: resolved.elementSchema,
        };
    }

    private _extractLiteralInitializer(initNode: any, depth: number = 0): any {
        const ts = this._ts;
        if (!initNode || depth > 5) return undefined;
        if (ts.isStringLiteral(initNode) || ts.isNoSubstitutionTemplateLiteral(initNode)) {
            return initNode.text;
        }
        if (ts.isNumericLiteral(initNode)) {
            return Number(initNode.text);
        }
        if (ts.isPrefixUnaryExpression(initNode) && initNode.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(initNode.operand)) {
            return -Number(initNode.operand.text);
        }
        if (initNode.kind === ts.SyntaxKind.TrueKeyword) return true;
        if (initNode.kind === ts.SyntaxKind.FalseKeyword) return false;
        if (initNode.kind === ts.SyntaxKind.NullKeyword) return null;
        if (ts.isArrayLiteralExpression(initNode)) {
            const arr: any[] = [];
            for (const el of initNode.elements || []) {
                const v = this._extractLiteralInitializer(el, depth + 1);
                if (v === undefined) return arr.length === 0 ? [] : undefined;
                arr.push(v);
            }
            return arr;
        }
        if (ts.isObjectLiteralExpression(initNode)) {
            const obj: Record<string, any> = {};
            for (const prop of initNode.properties || []) {
                if (!ts.isPropertyAssignment(prop)) continue;
                const nameNode = prop.name;
                const key =
                    ts.isIdentifier(nameNode) || ts.isStringLiteral(nameNode) || ts.isNumericLiteral(nameNode)
                        ? nameNode.text
                        : '';
                if (!key) continue;
                const v = this._extractLiteralInitializer(prop.initializer, depth + 1);
                if (v !== undefined) {
                    obj[key] = v;
                }
            }
            return obj;
        }
        return undefined;
    }

    private _inferFromInitializer(initNode: any): Omit<JsonSchemaField, 'name' | 'tsType'> {
        const ts = this._ts;
        const lit = this._extractLiteralInitializer(initNode);
        if (typeof lit === 'string') return { kind: 'primitive', primitiveHint: 'string', defaultValue: lit };
        if (typeof lit === 'number') return { kind: 'primitive', primitiveHint: 'number', defaultValue: lit };
        if (typeof lit === 'boolean') return { kind: 'primitive', primitiveHint: 'boolean', defaultValue: lit };
        if (initNode && ts.isArrayLiteralExpression(initNode)) {
            return { kind: 'array', defaultValue: [] };
        }
        if (initNode && (ts.isObjectLiteralExpression(initNode) || ts.isNewExpression(initNode))) {
            return { kind: 'object', defaultValue: {}, fields: [] };
        }
        return { kind: 'primitive', primitiveHint: 'any', defaultValue: 0 };
    }

    private _resolveTypeNode(
        typeNode: any,
        owner: ParsedDeclEntry,
        visited: Set<string>,
        depth: number
    ): Omit<JsonSchemaField, 'name' | 'tsType'> {
        const ts = this._ts;
        if (!typeNode) {
            return { kind: 'primitive', primitiveHint: 'any', defaultValue: 0 };
        }

        if (ts.isParenthesizedTypeNode(typeNode)) {
            return this._resolveTypeNode(typeNode.type, owner, visited, depth);
        }

        if (ts.isTypeOperatorNode(typeNode)) {
            return this._resolveTypeNode(typeNode.type, owner, visited, depth);
        }

        if (typeNode.kind === ts.SyntaxKind.NumberKeyword) {
            return { kind: 'primitive', primitiveHint: 'number', defaultValue: 0 };
        }
        if (typeNode.kind === ts.SyntaxKind.StringKeyword) {
            return { kind: 'primitive', primitiveHint: 'string', defaultValue: '' };
        }
        if (typeNode.kind === ts.SyntaxKind.BooleanKeyword) {
            return { kind: 'primitive', primitiveHint: 'boolean', defaultValue: false };
        }
        if (ts.isLiteralTypeNode(typeNode)) {
            const lit = this._extractLiteralInitializer(typeNode.literal);
            if (typeof lit === 'string') return { kind: 'primitive', primitiveHint: 'string', defaultValue: lit };
            if (typeof lit === 'number') return { kind: 'primitive', primitiveHint: 'number', defaultValue: lit };
            if (typeof lit === 'boolean') return { kind: 'primitive', primitiveHint: 'boolean', defaultValue: lit };
        }

        if (ts.isArrayTypeNode(typeNode)) {
            const elem = this._resolveTypeNode(typeNode.elementType, owner, visited, depth + 1);
            return {
                kind: 'array',
                defaultValue: [],
                elementSchema: {
                    name: 'item',
                    kind: elem.kind,
                    primitiveHint: elem.primitiveHint,
                    tsType: typeNode.elementType.getText(owner.sf),
                    defaultValue: elem.defaultValue,
                    fields: elem.fields,
                },
            };
        }

        if (ts.isTupleTypeNode(typeNode)) {
            return { kind: 'array', defaultValue: [] };
        }

        if (ts.isUnionTypeNode(typeNode)) {
            const nonNullish = (typeNode.types || []).filter(
                (t: any) =>
                    t.kind !== ts.SyntaxKind.UndefinedKeyword &&
                    t.kind !== ts.SyntaxKind.NullKeyword &&
                    !(ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword)
            );
            if (nonNullish.length > 0) {
                return this._resolveTypeNode(nonNullish[0], owner, visited, depth);
            }
        }

        if (ts.isTypeLiteralNode(typeNode) && depth < 4) {
            const nestedFields: JsonSchemaField[] = [];
            const objDef: Record<string, any> = {};
            for (const member of typeNode.members || []) {
                if (ts.isPropertySignature(member)) {
                    const f = this._fromPropertyMember(member, owner, visited, depth + 1);
                    if (f) {
                        nestedFields.push(f);
                        objDef[f.name] = f.defaultValue;
                    }
                }
            }
            return { kind: 'object', defaultValue: objDef, fields: nestedFields };
        }

        if (ts.isTypeReferenceNode(typeNode)) {
            const refName = typeNode.typeName?.getText?.(owner.sf) || '';
            const bareName = refName.split('.').pop() || refName;

            if (bareName === 'Array' || bareName === 'ReadonlyArray') {
                const arg0 = typeNode.typeArguments?.[0];
                const elem = arg0 ? this._resolveTypeNode(arg0, owner, visited, depth + 1) : null;
                return {
                    kind: 'array',
                    defaultValue: [],
                    elementSchema: elem
                        ? {
                              name: 'item',
                              kind: elem.kind,
                              primitiveHint: elem.primitiveHint,
                              tsType: arg0.getText(owner.sf),
                              defaultValue: elem.defaultValue,
                              fields: elem.fields,
                          }
                        : undefined,
                };
            }

            if (
                bareName === 'Int32Array' ||
                bareName === 'Uint32Array' ||
                bareName === 'Float32Array' ||
                bareName === 'Float64Array' ||
                bareName === 'Uint8Array' ||
                bareName === 'Int16Array' ||
                bareName === 'Uint16Array'
            ) {
                return {
                    kind: 'array',
                    defaultValue: [],
                    elementSchema: {
                        name: 'item',
                        kind: 'primitive',
                        primitiveHint: 'number',
                        tsType: 'number',
                        defaultValue: 0,
                    },
                };
            }

            const enumHit = this._enums.get(bareName);
            if (enumHit) {
                return {
                    kind: 'primitive',
                    primitiveHint: enumHit.hint,
                    defaultValue: enumHit.defaultValue,
                };
            }

            const decl = this._lookupDecl(bareName, owner.relFile);
            if (decl && depth < 4 && !visited.has(decl.id)) {
                const nextVisited = new Set(visited);
                nextVisited.add(decl.id);
                const subFields = this.resolveDeclFields(decl, nextVisited, depth + 1);
                const objDef: Record<string, any> = {};
                for (const sf of subFields) {
                    objDef[sf.name] = sf.defaultValue;
                }
                return {
                    kind: 'object',
                    defaultValue: objDef,
                    fields: subFields,
                };
            }

            return { kind: 'object', defaultValue: {}, fields: [] };
        }

        return { kind: 'primitive', primitiveHint: 'any', defaultValue: 0 };
    }

    private _lookupDecl(name: string, preferRelFile: string): ParsedDeclEntry | null {
        const list = this._declByName.get(name);
        if (!list || list.length === 0) return null;
        return list.find((e) => e.relFile === preferRelFile) || list[0];
    }
}
