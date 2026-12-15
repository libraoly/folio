import { describe, expect, it } from "vite-plus/test";
import { middleTruncate, stringDisplayWidth } from "./text";

describe("middleTruncate", () => {
  it("preserves filenames, extensions, and CJK strings cleanly", () => {
    expect(middleTruncate("short.png", 20)).toBe("short.png");
    const truncated = middleTruncate("L1040892_Darkroom_Print_Final.PNG", 18);
    expect(Array.from(truncated).length).toBe(18);
    expect(truncated).toContain("…");
    expect(truncated.endsWith(".PNG")).toBe(true);

    const cjk = middleTruncate("京都秋叶摄影归档原始素材文件夹", 10);
    expect(stringDisplayWidth(cjk)).toBeLessThanOrEqual(10);
    expect(cjk).toContain("…");
    expect(cjk.startsWith("京都")).toBe(true);
    expect(cjk.endsWith("文件夹") || cjk.endsWith("件夹")).toBe(true);
  });
});
