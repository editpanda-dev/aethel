// 공간 해시 그리드 — AOI(관심 영역) 질의용
export class SpatialGrid<T> {
  private cells = new Map<number, Map<string, T>>();
  private where = new Map<string, number>();
  constructor(private cellSize = 32) {}
  private key(x: number, z: number): number { return (Math.floor(x / this.cellSize) + 512) * 4096 + (Math.floor(z / this.cellSize) + 512); }
  upsert(id: string, item: T, x: number, z: number): void {
    const k = this.key(x, z); const prev = this.where.get(id);
    if (prev === k) { this.cells.get(k)!.set(id, item); return; }
    if (prev !== undefined) { const c = this.cells.get(prev); c?.delete(id); if (c && c.size === 0) this.cells.delete(prev); }
    let cell = this.cells.get(k); if (!cell) this.cells.set(k, (cell = new Map()));
    cell.set(id, item); this.where.set(id, k);
  }
  remove(id: string): void {
    const prev = this.where.get(id); if (prev === undefined) return;
    const c = this.cells.get(prev); c?.delete(id); if (c && c.size === 0) this.cells.delete(prev);
    this.where.delete(id);
  }
  /** (x,z) 중심 반경 r 안의 후보(셀 단위 근사 → 호출 측에서 거리 필터) */
  query(x: number, z: number, r: number, out: T[] = []): T[] {
    const cs = this.cellSize;
    const x0 = Math.floor((x - r) / cs), x1 = Math.floor((x + r) / cs), z0 = Math.floor((z - r) / cs), z1 = Math.floor((z + r) / cs);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const cell = this.cells.get((cx + 512) * 4096 + (cz + 512)); if (!cell) continue;
      for (const v of cell.values()) out.push(v);
    }
    return out;
  }
  get size(): number { return this.where.size; }
}
