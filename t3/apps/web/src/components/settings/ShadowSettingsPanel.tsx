import { Textarea } from "../ui/textarea";
import { DEFAULT_SHADOW_REVIEW_SKILL } from "@t3tools/contracts";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { searchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
  useScopedSettingsMixed,
} from "./useScopedSettings";

export function ShadowSettingsPanel() {
  const settings = useScopedSettings();
  const update = useUpdateScopedSettings();
  const mixedSkill = useScopedSettingsMixed(["shadowReviewSkill"]);
  const mixedModel = useScopedSettingsMixed(["shadowReviewModel"]);
  const mixedBudget = useScopedSettingsMixed(["shadowReviewBudget"]);
  return (
    <SettingsSection id="shadow-agent" title="Shadow agent">
      <SettingsRow
        serverScoped
        settingKeys={["shadowReviewModel"]}
        {...searchableSetting("shadow-review-model")}
        description="Uses your existing OMP sign-in. Choose a lower-cost model for routine reviews."
        control={
          <div className="w-64">
            <Input
              key={`${mixedModel}:${settings.shadowReviewModel}`}
              aria-label="Shadow review model"
              defaultValue={mixedModel ? "" : settings.shadowReviewModel}
              placeholder={mixedModel ? "Mixed" : "provider/model"}
              maxLength={200}
              onBlur={(e) => {
                const model = e.target.value.trim();
                if (model) update({ shadowReviewModel: model });
              }}
            />
          </div>
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["shadowReviewBudget"]}
        {...searchableSetting("shadow-review-budget")}
        description="USD allowance per conversation. Up to $0.25 is reserved per review; requests already running can exceed this. Reported pricing may differ from subscription billing."
        control={
          <div className="w-28">
            <Input
              key={`${mixedBudget}:${settings.shadowReviewBudget}`}
              aria-label="Shadow spending allowance"
              type="number"
              min="0.05"
              max="20"
              step="0.05"
              defaultValue={mixedBudget ? "" : settings.shadowReviewBudget}
              placeholder={mixedBudget ? "Mixed" : "1.00"}
              onBlur={(e) => {
                const budget = e.target.valueAsNumber;
                if (Number.isFinite(budget) && budget >= 0.05 && budget <= 20)
                  update({ shadowReviewBudget: budget });
              }}
            />
          </div>
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["shadowReviewSkill"]}
        {...searchableSetting("shadow-review-skill")}
        description="Edit Shadow’s review skill in Markdown to set its priorities. Applied to the next review; existing findings stay unchanged."
        control={
          <div className="w-full max-w-xl space-y-2">
            <Textarea
              key={`${mixedSkill}:${settings.shadowReviewSkill}`}
              aria-label="Shadow review skill"
              defaultValue={mixedSkill ? "" : settings.shadowReviewSkill}
              placeholder={mixedSkill ? "Mixed" : "Review priorities"}
              rows={10}
              maxLength={12000}
              onBlur={(e) => {
                const skill = e.target.value.trim();
                if (skill) update({ shadowReviewSkill: skill });
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => update({ shadowReviewSkill: DEFAULT_SHADOW_REVIEW_SKILL })}
            >
              Restore default skill
            </Button>
          </div>
        }
      />
    </SettingsSection>
  );
}
