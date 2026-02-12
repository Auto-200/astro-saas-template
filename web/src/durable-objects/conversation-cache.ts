/**
 * Durable Object storage cache manager (migrated from a reference project)
 */

interface ConversationHistory {
  messages: Array<{ role: string; content: string }>;
  loadedAt: number;
}

interface CacheStats {
  conversationCount: number;
  totalMessages: number;
  storageHits: number;
  d1Hits: number;
}

export class ConversationCache {
  private storage: DurableObjectStorage;
  private stats = { storageHits: 0, d1Hits: 0 };

  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
  }

  async get(conversationId: string): Promise<Array<{ role: string; content: string }> | undefined> {
    const storageKey = `conv:${conversationId}`;
    const entry = await this.storage.get<ConversationHistory>(storageKey);
    if (entry) {
      this.stats.storageHits++;
      return entry.messages;
    }
    this.stats.d1Hits++;
    return undefined;
  }

  async set(conversationId: string, messages: Array<{ role: string; content: string }>) {
    const storageKey = `conv:${conversationId}`;
    const entry: ConversationHistory = { messages, loadedAt: Date.now() };
    await this.storage.put(storageKey, entry);
  }

  async append(conversationId: string, message: { role: string; content: string }) {
    const storageKey = `conv:${conversationId}`;
    const entry = await this.storage.get<ConversationHistory>(storageKey);
    if (entry) {
      entry.messages.push(message);
      await this.storage.put(storageKey, entry);
      return;
    }
    await this.set(conversationId, [message]);
  }

  async getStats(): Promise<CacheStats> {
    const allEntries = await this.storage.list<ConversationHistory>({ prefix: "conv:" });
    let totalMessages = 0;
    for (const entry of allEntries.values()) totalMessages += entry.messages.length;
    return {
      conversationCount: allEntries.size,
      totalMessages,
      storageHits: this.stats.storageHits,
      d1Hits: this.stats.d1Hits,
    };
  }

  async clear() {
    await this.storage.deleteAll();
  }
}
