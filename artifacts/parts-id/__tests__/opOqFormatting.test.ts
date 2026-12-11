import { formatOpOq } from "../utils/opOqFormatting";

describe("formatOpOq", () => {
  it.each([
    [0, "0"],
    [999, "999"],
    [1000, "1,000"],
    [1234567, "1,234,567"],
    ["1234", "1,234"],
  ])("formats %s as %s", (value, expected) => {
    expect(formatOpOq(value)).toBe(expected);
  });

  it("leaves invalid editor text unchanged", () => {
    expect(formatOpOq("12.5")).toBe("12.5");
    expect(formatOpOq("-1")).toBe("-1");
  });
});
