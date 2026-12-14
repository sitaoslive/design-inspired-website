import { describe, it, expect } from "vitest";
import { parseAcquisitionPaste, acquisitionColumns } from "@/domain/acquisition";
describe("Acquisition evidence", () => {
  it("parses reviewed spreadsheet rows and rejects incomplete evidence", () => {
    const header = acquisitionColumns.join("\t");
    const row = [
      "Fixture",
      "fixture.example",
      "sales@fixture.example",
      "https://fixture.example",
      "https://fixture.example/contact",
      "ecommerce",
      "wow_reel",
      "Documented creative opportunity",
      "5",
      "4",
      "Reviewed campaign evidence",
    ].join("\t");
    expect(parseAcquisitionPaste(header + "\n" + row)[0]?.designScore).toBe(5);
    expect(() =>
      parseAcquisitionPaste(header + "\n" + row.replace("https://fixture.example/contact", "")),
    ).toThrow();
  });
});
