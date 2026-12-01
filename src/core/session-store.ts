import { CachedDocumentSession } from './types';

const SELF_SAVE_GRACE_MS = 1200;

class SessionStore {
    private _sessions = new Map<string, CachedDocumentSession>();
    private _lastSelfSaves = new Map<string, number>();

    public get(uuid: string): CachedDocumentSession | undefined {
        return this._sessions.get(uuid);
    }

    public set(session: CachedDocumentSession): void {
        this._sessions.set(session.uuid, session);
    }

    public updateCursor(uuid: string, anchor: number, head: number, scrollTop: number, scrollLeft: number): void {
        const existing = this._sessions.get(uuid);
        if (!existing) return;
        existing.anchor = anchor;
        existing.head = head;
        existing.scrollTop = scrollTop;
        existing.scrollLeft = scrollLeft;
    }

    public updateDraft(uuid: string, content: string): void {
        const existing = this._sessions.get(uuid);
        if (!existing) return;
        existing.content = content;
        existing.dirty = content !== existing.savedContent;
    }

    public markSelfSaving(uuid: string): void {
        const now = Date.now();
        this._lastSelfSaves.set(uuid, now);
        const existing = this._sessions.get(uuid);
        if (existing) {
            existing.lastSelfSaveAt = now;
        }
    }

    public markSaved(uuid: string, savedContent: string, mtimeMs: number): void {
        const now = Date.now();
        this._lastSelfSaves.set(uuid, now);
        const existing = this._sessions.get(uuid);
        if (existing) {
            existing.savedContent = savedContent;
            existing.content = savedContent;
            existing.dirty = false;
            existing.mtimeMs = mtimeMs;
            existing.externalConflict = false;
            existing.lastSelfSaveAt = now;
        }
    }

    public isRecentSelfSave(uuid: string): boolean {
        const ts = this._lastSelfSaves.get(uuid);
        if (!ts) return false;
        return Date.now() - ts < SELF_SAVE_GRACE_MS;
    }

    public getDirtyCount(): number {
        let count = 0;
        for (const s of this._sessions.values()) {
            if (s.dirty) count++;
        }
        return count;
    }

    public delete(uuid: string): void {
        this._sessions.delete(uuid);
    }

    public clear(): void {
        this._sessions.clear();
        this._lastSelfSaves.clear();
    }
}

export const sessionStore = new SessionStore();
