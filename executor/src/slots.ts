/** A counting semaphore where high-priority waiters are always served before low-priority ones. */
export class PrioritySlots {
  private readonly capacity: number;
  private inUse = 0;
  private readonly high: Array<() => void> = [];
  private readonly low: Array<() => void> = [];

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  acquire(highPriority: boolean): Promise<() => void> {
    return new Promise((resolve) => {
      const grant = () => {
        this.inUse++;
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          this.inUse--;
          this.next();
        });
      };
      if (this.inUse < this.capacity) grant();
      else (highPriority ? this.high : this.low).push(grant);
    });
  }

  get active(): number {
    return this.inUse;
  }

  get waiting(): number {
    return this.high.length + this.low.length;
  }

  private next() {
    if (this.inUse >= this.capacity) return;
    const waiter = this.high.shift() ?? this.low.shift();
    waiter?.();
  }
}
