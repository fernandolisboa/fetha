import { requirePageUser } from "@/modules/auth";
import {
  ForexDataPanel,
  ForexKeysPanel,
  ForexPairsPanel,
  getMyForexSettings,
  t as forexStrings,
} from "@/modules/forex";

import { SettingsSection } from "../_components/settings-section";

// A first refresh asks up to 5000 hourly bars per pair and stores them all in one action.
export const maxDuration = 300;

export default async function ForexSettingsPage() {
  await requirePageUser();
  const settings = await getMyForexSettings();

  return (
    <div className="@container">
      <div className="grid items-start gap-[14px] @min-[50rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <SettingsSection
          title={forexStrings.panel.title}
          subtitle={forexStrings.panel.subtitle}
          className="min-w-0"
        >
          <ForexKeysPanel
            twelveData={settings.twelveData}
            oanda={settings.oanda}
            oandaEnvironment={settings.oandaEnvironment}
          />
        </SettingsSection>

        <div className="flex min-w-0 flex-col gap-[14px]">
          <SettingsSection title={forexStrings.pairs.title} subtitle={forexStrings.pairs.help}>
            <ForexPairsPanel pairs={settings.pairs} />
          </SettingsSection>
          <SettingsSection title={forexStrings.data.title} subtitle={forexStrings.data.subtitle}>
            <ForexDataPanel
              source={settings.source}
              coverage={settings.coverage}
              creditsToday={settings.creditsToday}
            />
          </SettingsSection>
        </div>
      </div>
    </div>
  );
}
