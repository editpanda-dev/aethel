// Semantic Clock: 구역별 직렬 FIFO 큐. 같은 구역의 LLM 판정은 절대 동시에 커밋되지 않는다.
// (Fast Clock 20Hz 루프와 완전히 분리 — LLM 지연이 조작을 막지 않는다)
import type { ZoneId } from '@aethel/shared';

export interface QueueTrace { zoneId: ZoneId; label: string; phase: 'start' | 'end'; at: number }

export class ZoneQueue {
  private tails = new Map<ZoneId, Promise<unknown>>();
  private pending = 0;
  readonly trace: QueueTrace[] = [];
  private depth = new Map<ZoneId, number>();

  enqueue<T>(zoneId: ZoneId, label: string, job: () => Promise<T>): Promise<T> {
    const tail = this.tails.get(zoneId) ?? Promise.resolve();
    this.pending++; this.depth.set(zoneId, (this.depth.get(zoneId) ?? 0) + 1);
    const run = tail.then(async () => {
      this.push({ zoneId, label, phase: 'start', at: Date.now() });
      try { return await job(); }
      finally { this.push({ zoneId, label, phase: 'end', at: Date.now() }); this.pending--; this.depth.set(zoneId, (this.depth.get(zoneId) ?? 1) - 1); }
    });
    this.tails.set(zoneId, run.catch(() => undefined));
    return run;
  }
  private push(t: QueueTrace): void { this.trace.push(t); if (this.trace.length > 500) this.trace.shift(); }
  depthOf(zoneId: ZoneId): number { return this.depth.get(zoneId) ?? 0; }
  get busy(): number { return this.pending; }
  async idle(timeoutMs = 5000): Promise<void> {
    const start = Date.now();
    while (this.pending > 0 && Date.now() - start < timeoutMs) await new Promise((r) => setTimeout(r, 10));
  }
}
