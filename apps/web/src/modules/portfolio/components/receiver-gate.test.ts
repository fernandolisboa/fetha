import { describe, expect, it, vi } from "vitest";

import { createReceiverGate } from "./receiver-gate";

describe("a review that arrives after its dialog closed", () => {
  it("is received while the dialog that sent it is open", () => {
    const receive = vi.fn();
    createReceiverGate().receiver(receive)("review");
    expect(receive).toHaveBeenCalledWith("review");
  });

  it("is dropped once the dialog was reset", () => {
    const gate = createReceiverGate();
    const receive = vi.fn();
    const late = gate.receiver(receive);
    gate.close();
    late("review");
    expect(receive).not.toHaveBeenCalled();

    gate.receiver(receive)("next");
    expect(receive).toHaveBeenCalledExactlyOnceWith("next");
  });
});
