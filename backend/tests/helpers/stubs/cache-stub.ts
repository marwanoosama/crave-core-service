import {ICacheProvider} from "../../../src/pkg/cache/cache.interface";

export class CacheStub implements ICacheProvider {
    private store = new Map<string, any>();

    async get(key: string): Promise<any> {
        return this.store.get(key) ?? null;
    }

    async set(key: string, value: any): Promise<any> {
        this.store.set(key, value);
    }

    async del(key: string): Promise<any> {
        this.store.delete(key);
    }

    reset(): void {
        this.store.clear();
    }
}

export const cacheStub = new CacheStub();
