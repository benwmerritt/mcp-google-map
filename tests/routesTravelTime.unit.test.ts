import assert from "node:assert/strict";
import test from "node:test";
import { RoutesService } from "../src/services/RoutesService.js";

const MOCK_ROUTES_RESPONSE = {
  routes: [{ distanceMeters: 12000, duration: "1500s", staticDuration: "1200s", legs: [] }],
};

async function captureBodies(response: unknown, run: (bodies: any[]) => Promise<void>) {
  const originalFetch = globalThis.fetch;
  const bodies: any[] = [];
  globalThis.fetch = async (_url: any, init: any) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify(response), { status: 200 });
  };
  try {
    await run(bodies);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("driving routes are traffic-aware and report the no-traffic duration", async () => {
  await captureBodies(MOCK_ROUTES_RESPONSE, async (bodies) => {
    const departureTime = new Date("2030-01-07T08:30:00+10:30");
    const result = await new RoutesService("test-api-key").computeRoutes({
      origin: "Adelaide SA",
      destination: "Glenelg SA",
      departureTime,
    });

    assert.equal(bodies[0].routingPreference, "TRAFFIC_AWARE");
    assert.equal(bodies[0].departureTime, departureTime.toISOString());
    assert.deepEqual(result.total_duration, { value: 1500, text: "25 mins" });
    assert.deepEqual(result.duration_without_traffic, { value: 1200, text: "20 mins" });
  });
});

test("transit routes and matrices accept an arrival time", async () => {
  await captureBodies(MOCK_ROUTES_RESPONSE, async (bodies) => {
    const arrivalTime = new Date("2030-01-07T09:00:00+10:30");
    const result = await new RoutesService("test-api-key").computeRoutes({
      origin: "Adelaide SA",
      destination: "Glenelg SA",
      mode: "transit",
      arrivalTime,
    });
    assert.equal(bodies[0].arrivalTime, arrivalTime.toISOString());
    assert.equal(bodies[0].departureTime, undefined);
    assert.equal(result.duration_without_traffic, undefined);
  });

  await captureBodies([], async (bodies) => {
    const arrivalTime = new Date("2030-01-07T09:00:00+10:30");
    await new RoutesService("test-api-key").computeRouteMatrix({
      origins: ["Adelaide SA"],
      destinations: ["Glenelg SA"],
      mode: "transit",
      arrivalTime,
    });
    assert.equal(bodies[0].arrivalTime, arrivalTime.toISOString());
  });
});

test("arrival time outside transit fails before calling Google", async () => {
  await captureBodies(MOCK_ROUTES_RESPONSE, async (bodies) => {
    const service = new RoutesService("test-api-key");
    const arrivalTime = new Date("2030-01-07T09:00:00+10:30");
    await assert.rejects(
      service.computeRoutes({ origin: "Adelaide SA", destination: "Glenelg SA", arrivalTime }),
      /only supported with mode "transit"/
    );
    await assert.rejects(
      service.computeRouteMatrix({ origins: ["Adelaide SA"], destinations: ["Glenelg SA"], arrivalTime }),
      /only supported with mode "transit"/
    );
    assert.equal(bodies.length, 0);
  });
});
