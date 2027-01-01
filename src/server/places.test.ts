import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("Google address suggestions", () => {
  it("reads suggestions and drops ones without a place id", async () => {
    const { readSuggestions } = await import("./places");
    const body = {
      suggestions: [
        { placePrediction: { placeId: "abc", text: { text: "1141 W Highland Ave, San Bernardino, CA, USA" }, structuredFormat: { mainText: { text: "1141 W Highland Ave" }, secondaryText: { text: "San Bernardino, CA, USA" } } } },
        { placePrediction: { text: { text: "no id" } } },
        { queryPrediction: { text: { text: "a query" } } },
        { placePrediction: { placeId: "def", text: { text: "Only whole text" } } },
      ],
    };
    expect(readSuggestions(body)).toEqual([
      { placeId: "abc", main: "1141 W Highland Ave", secondary: "San Bernardino, CA, USA" },
      { placeId: "def", main: "Only whole text", secondary: "" },
    ]);
    expect(readSuggestions(null)).toEqual([]);
    expect(readSuggestions({})).toEqual([]);
  });

  it("splits a place's address into the billing fields", async () => {
    const { readAddressComponents } = await import("./places");
    const body = {
      addressComponents: [
        { longText: "1141", shortText: "1141", types: ["street_number"] },
        { longText: "West Highland Avenue", shortText: "W Highland Ave", types: ["route"] },
        { longText: "Suite 2", shortText: "Suite 2", types: ["subpremise"] },
        { longText: "San Bernardino", shortText: "San Bernardino", types: ["locality", "political"] },
        { longText: "California", shortText: "CA", types: ["administrative_area_level_1", "political"] },
        { longText: "92405", shortText: "92405", types: ["postal_code"] },
      ],
    };
    expect(readAddressComponents(body)).toEqual({ line1: "1141 W Highland Ave", line2: "Suite 2", city: "San Bernardino", state: "CA", postalCode: "92405" });
  });

  it("leaves out parts Google doesn't give and falls back to a neighborhood for the city", async () => {
    const { readAddressComponents } = await import("./places");
    const body = {
      addressComponents: [
        { longText: "Main Street", shortText: "Main St", types: ["route"] },
        { longText: "Brooklyn", shortText: "Brooklyn", types: ["sublocality_level_1", "sublocality"] },
        { longText: "New York", shortText: "NY", types: ["administrative_area_level_1"] },
      ],
    };
    expect(readAddressComponents(body)).toEqual({ line1: "Main St", line2: null, city: "Brooklyn", state: "NY", postalCode: null });
    expect(readAddressComponents(null)).toEqual({ line1: null, line2: null, city: null, state: null, postalCode: null });
  });
});
