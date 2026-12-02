import { requireUser } from "@/modules/auth";
import { ForexSettingsPanel, getMyForexSettings, t as forexStrings } from "@/modules/forex";

import { SettingsSection } from "../_components/settings-section";

export default async function ForexSettingsPage() {
  await requireUser();
  const settings = await getMyForexSettings();

  return (
    <SettingsSection
      title={forexStrings.panel.title}
      subtitle={forexStrings.panel.subtitle}
      className="max-w-3xl"
    >
      <ForexSettingsPanel
        pairs={settings.pairs}
        oandaEnvironment={settings.oandaEnvironment}
        twelveData={settings.twelveData}
        oanda={settings.oanda}
        source={settings.source}
        coverage={settings.coverage}
        creditsToday={settings.creditsToday}
      />
    </SettingsSection>
  );
}
