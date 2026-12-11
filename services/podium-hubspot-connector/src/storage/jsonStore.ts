import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Tiny atomic JSON key/value store for idempotency + unmatched queues.
 * Sufficient for a thin connector; swap for Postgres later if needed.
 */
export class JsonStore<T> {
  private cache: Map<string, T> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly memoryOnly = false,
  ) {}

  private async ensureLoaded(): Promise<Map<string, T>> {
    if (this.cache) return this.cache;
    if (this.memoryOnly) {
      this.cache = new Map();
      return this.cache;
    }
    try {
      const raw = await readFile(this.filePath, "utf8");
      const obj = JSON.parse(raw) as Record<string, T>;
      this.cache = new Map(Object.entries(obj));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") throw err;
      this.cache = new Map();
    }
    return this.cache;
  }

  private async persist(): Promise<void> {
    if (this.memoryOnly || !this.cache) return;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const payload = JSON.stringify(Object.fromEntries(this.cache), null, 2);
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(tmp, payload, "utf8");
    await rename(tmp, this.filePath);
  }

  async get(key: string): Promise<T | undefined> {
    const map = await this.ensureLoaded();
    return map.get(key);
  }

  async has(key: string): Promise<boolean> {
    const map = await this.ensureLoaded();
    return map.has(key);
  }

  async set(key: string, value: T): Promise<void> {
    const map = await this.ensureLoaded();
    map.set(key, value);
    this.writeChain = this.writeChain.then(() => this.persist());
    await this.writeChain;
  }

  async values(): Promise<T[]> {
    const map = await this.ensureLoaded();
    return [...map.values()];
  }

  async size(): Promise<number> {
    const map = await this.ensureLoaded();
    return map.size;
  }
}
