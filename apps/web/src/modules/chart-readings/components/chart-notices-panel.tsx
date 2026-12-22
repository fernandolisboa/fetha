import { getMyChartNotices } from "../queries";
import { ChartNoticeList } from "./chart-notice-list";

export async function ChartNoticesPanel() {
  const { session, notices } = await getMyChartNotices();
  return session ? <ChartNoticeList session={session} notices={notices} /> : null;
}
