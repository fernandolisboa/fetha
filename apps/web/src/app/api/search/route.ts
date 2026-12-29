import { answerSignedInRead } from "@/modules/auth";
import { searchOptionSeriesForUser } from "@/modules/market-data";
import type { SearchOutcomes } from "@/modules/shell";
import { searchStrategiesForUser } from "@/modules/strategies";
import { searchInstrumentsForUser } from "@/modules/watchlist";

export async function GET(request: Request): Promise<Response> {
  return answerSignedInRead(request, async (user) => {
    const input = { query: new URL(request.url).searchParams.get("q") ?? "" };
    const [instruments, optionSeries, strategies] = await Promise.all([
      searchInstrumentsForUser(user, input),
      searchOptionSeriesForUser(user, input),
      searchStrategiesForUser(user, input),
    ]);
    return { body: { instruments, optionSeries, strategies } satisfies SearchOutcomes };
  });
}
