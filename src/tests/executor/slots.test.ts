import { describe, expect, it } from "vitest";
import { PrioritySlots } from "../../../executor/src/slots.ts";

describe("PrioritySlots", () => {
  it("caps concurrency and serves high-priority waiters first", async () => {
    const slots = new PrioritySlots(1);
    const order: string[] = [];
    const first = await slots.acquire(false);
    const low = slots.acquire(false).then((release) => {
      order.push("low");
      release();
    });
    const high = slots.acquire(true).then((release) => {
      order.push("high");
      release();
    });
    expect(slots.waiting).toBe(2);
    first();
    await Promise.all([low, high]);
    expect(order).toEqual(["high", "low"]);
    expect(slots.active).toBe(0);
  });

  it("ignores a double release", async () => {
    const slots = new PrioritySlots(1);
    const release = await slots.acquire(true);
    release();
    release();
    expect(slots.active).toBe(0);
  });
});
