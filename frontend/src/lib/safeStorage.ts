// localStorage throws in private windows and when site data is blocked. These
// never throw: a page that can't remember something still has to load.

export const safeGet = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
export const safeSet = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* not remembered */ } };
export const safeRemove = (key: string): void => { try { localStorage.removeItem(key); } catch { /* nothing to remove */ } };
