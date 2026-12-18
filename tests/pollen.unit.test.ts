import assert from "node:assert/strict";
import test from "node:test";
import { Pollen } from "../src/tools/maps/pollen.js";

const MOCK_POLLEN_RESPONSE = {
  regionCode: "AU",
  dailyInfo: [
    {
      date: { year: 2026, month: 12, day: 9 },
      pollenTypeInfo: [
        {
          code: "GRASS",
          displayName: "Grass",
          inSeason: true,
          indexInfo: {
            code: "UPI",
            displayName: "Universal Pollen Index",
            value: 4,
            category: "High",
            indexDescription: "People with high allergy to pollen are likely to experience symptoms",
            color: { red: 1 },
          },
          healthRecommendations: ["Keep windows closed."],
        },
        { code: "WEED", displayName: "Weed" },
      ],
      plantInfo: [
        {
          code: "GRAMINALES",
          displayName: "Grasses",
          inSeason: true,
          indexInfo: { value: 4, category: "High" },
          plantDescription: { family: "Poaceae" },
        },
        { code: "BIRCH", displayName: "Birch" },
      ],
    },
  ],
};

async function withFetch(response: Response, run: (requests: Array<{ url: URL; init: any }>) => Promise<void>) {
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.GOOGLE_MAPS_API_KEY;
  const requests: Array<{ url: URL; init: any }> = [];
  process.env.GOOGLE_MAPS_API_KEY = "test-google-key";
  globalThis.fetch = async (url: any, init: any) => {
    requests.push({ url: new URL(String(url)), init });
    return response;
  };
  try {
    await run(requests);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previousKey;
  }
}

test("maps_pollen requests the forecast and returns daily pollen and plant indexes", async () => {
  await withFetch(new Response(JSON.stringify(MOCK_POLLEN_RESPONSE), { status: 200 }), async (requests) => {
    const result = await Pollen.ACTION({ latitude: -34.9285, longitude: 138.6007, days: 3 });

    assert.equal(requests.length, 1);
    const { url, init } = requests[0];
    assert.equal(url.origin + url.pathname, "https://pollen.googleapis.com/v1/forecast:lookup");
    assert.equal(url.searchParams.get("location.latitude"), "-34.9285");
    assert.equal(url.searchParams.get("location.longitude"), "138.6007");
    assert.equal(url.searchParams.get("days"), "3");
    assert.equal(url.searchParams.get("key"), null, "the Google key stays out of the URL");
    assert.equal(init.headers["X-Goog-Api-Key"], "test-google-key");

    assert.equal(result.isError, false);
    assert.deepEqual(JSON.parse(result.content[0].text), {
      regionCode: "AU",
      days: [
        {
          date: "2026-12-09",
          pollenTypes: [
            {
              code: "GRASS",
              displayName: "Grass",
              inSeason: true,
              index: 4,
              category: "High",
              indexDescription: "People with high allergy to pollen are likely to experience symptoms",
              healthRecommendations: ["Keep windows closed."],
            },
            { code: "WEED", displayName: "Weed", inSeason: false, index: null, category: null },
          ],
          plants: [{ code: "GRAMINALES", displayName: "Grasses", inSeason: true, index: 4, category: "High" }],
        },
      ],
    });
  });
});

test("maps_pollen defaults to one forecast day", async () => {
  await withFetch(new Response(JSON.stringify({ dailyInfo: [] }), { status: 200 }), async (requests) => {
    await Pollen.ACTION({ latitude: 0, longitude: 0 });
    assert.equal(requests[0].url.searchParams.get("days"), "1");
  });
});

test("maps_pollen reports Google's error message", async () => {
  const error = { error: { code: 400, message: "Information is unavailable for this location." } };
  await withFetch(new Response(JSON.stringify(error), { status: 400 }), async () => {
    const result = await Pollen.ACTION({ latitude: 25.03, longitude: 121.56 });
    assert.equal(result.isError, true);
    assert.equal(result.content[0].text, "Information is unavailable for this location.");
  });
});
