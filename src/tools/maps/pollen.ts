import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";

const NAME = "maps_pollen";
const DESCRIPTION =
  "Get the daily pollen forecast for a location — Universal Pollen Index (0-5) and category for grass, tree, and weed pollen, per-plant levels (e.g. birch, olive, ryegrass), and health recommendations, for today and up to 4 more days. Use when the user asks about hay fever or allergies, 'is the pollen bad today', or is planning outdoor time for someone with pollen allergies. Coverage: 65+ countries; returns an error where Google has no pollen data.";

const SCHEMA = {
  latitude: z.number().describe("Latitude coordinate"),
  longitude: z.number().describe("Longitude coordinate"),
  days: z.number().int().min(1).max(5).optional().describe("Forecast days including today, 1-5 (default: 1)"),
};

export type PollenParams = z.infer<z.ZodObject<typeof SCHEMA>>;

async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }> {
  try {
    const apiKey = getCurrentApiKey();
    const placesSearcher = new PlacesSearcher(apiKey);
    const result = await placesSearcher.getPollen(params.latitude, params.longitude, params.days);

    if (!result.success) {
      return {
        content: [{ type: "text", text: result.error || "Failed to get pollen forecast" }],
        isError: true,
      };
    }

    return {
      content: [{ type: "text", text: JSON.stringify(result.data, null, 2) }],
      isError: false,
    };
  } catch (error: any) {
    const errorMessage = error instanceof Error ? error.message : JSON.stringify(error);
    return {
      isError: true,
      content: [{ type: "text", text: `Error getting pollen forecast: ${errorMessage}` }],
    };
  }
}

export const Pollen = {
  NAME,
  DESCRIPTION,
  SCHEMA,
  ACTION,
};
