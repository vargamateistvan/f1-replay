import { describe, expect, it, beforeEach } from "vitest";
import { useRadioPlayback } from "./radioPlayback";

describe("useRadioPlayback", () => {
  beforeEach(() => {
    useRadioPlayback.setState({ byId: {}, activeId: null });
  });

  it("plays through the shared active session", () => {
    const { begin, setProgress, end } = useRadioPlayback.getState();
    begin("toast-1", "https://example.com/a.mp3", 44);
    expect(useRadioPlayback.getState()).toMatchObject({
      activeId: "toast-1",
      byId: {
        "toast-1": {
          driverNumber: 44,
          progress: 0,
          src: "https://example.com/a.mp3",
        },
      },
    });

    setProgress("toast-1", 0.42);
    expect(useRadioPlayback.getState().byId["toast-1"]?.progress).toBe(0.42);

    begin("toast-2", "https://example.com/b.mp3", 16);
    expect(useRadioPlayback.getState().activeId).toBe("toast-2");
    expect(useRadioPlayback.getState().byId["toast-1"]).toBeUndefined();

    end("toast-2");
    expect(useRadioPlayback.getState().byId).toEqual({});
    expect(useRadioPlayback.getState().activeId).toBeNull();
  });
});