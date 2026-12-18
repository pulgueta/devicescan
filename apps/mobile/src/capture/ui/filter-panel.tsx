import { Button } from "heroui-native/button";
import { ControlField } from "heroui-native/control-field";
import { Description } from "heroui-native/description";
import { Label } from "heroui-native/label";
import { Slider } from "heroui-native/slider";
import { Spinner } from "heroui-native/spinner";
import { Switch } from "heroui-native/switch";
import { TagGroup } from "heroui-native/tag-group";
import { Typography } from "heroui-native/text";
import { ScrollView, View } from "react-native";

import {
  FILTERS,
  autoNote,
  hasSlider,
  shadowSwitch,
  sliderLabel,
  startIntensity,
  stepIntensity,
  valueText,
} from "../application/filter-panel";
import type { FilterSettings } from "../application/filter-panel";
import { ROW_BUTTON } from "./crop-screen";
import type { Panel } from "./use-filter-preview";

export const FILTER_NOT_OPENED = {
  title: "The filters did not open",
  detail: "The pages did not change.",
};
export const PREVIEW_FAILED = {
  title: "The preview did not update",
  detail: "The pages did not change.",
};
export const FILTER_FAILED = {
  title: "The filter was not applied to all pages",
  detail: "Some pages can have the new filter. The other pages did not change.",
};

export function FilterPanel({
  panel,
  isApplying,
  onChange,
  onCancel,
  onApply,
}: {
  panel: Panel;
  isApplying: boolean;
  onChange: (settings: FilterSettings) => void;
  onCancel: () => void;
  onApply: () => void;
}) {
  if (panel.settings === null) {
    return (
      <View className="gap-3 px-4">
        <Typography className="text-on-camera">{panel.message}</Typography>
        <Button variant="ghost" className="bg-camera-control" onPress={onCancel}>
          <Button.Label className="text-on-camera">Close</Button.Label>
        </Button>
      </View>
    );
  }
  const { settings, picture } = panel;
  const { filter, intensity, removeShadows } = settings;
  const shadow = shadowSwitch(filter);
  const label = sliderLabel(filter);
  const value = valueText(intensity);
  const slider = hasSlider(filter);
  // Keep the space for the Auto note while the preview loads.
  const helper =
    filter === "black-and-white"
      ? "Higher keeps lighter marks black."
      : autoNote(filter, picture?.autoChoice);
  return (
    <ScrollView className="max-h-[65%] grow-0" contentContainerClassName="gap-3 px-4">
      <Typography weight="bold" accessibilityRole="header" className="text-on-camera">
        Filter for all pages
      </Typography>
      <TagGroup
        accessibilityLabel="Filter for all pages"
        selectionMode="single"
        size="lg"
        isDisabled={isApplying}
        selectedKeys={[filter]}
        onSelectionChange={(keys) => {
          const selected = FILTERS.find(({ id }) => keys.has(id));
          if (selected && selected.id !== filter) {
            onChange({
              filter: selected.id,
              intensity: startIntensity(selected.id),
              removeShadows,
            });
          }
        }}
      >
        <TagGroup.List>
          {FILTERS.map(({ id, label: name }) => (
            <TagGroup.Item
              key={id}
              id={id}
              className={id === filter ? "bg-on-camera" : "bg-camera-control"}
            >
              <TagGroup.ItemLabel className={id === filter ? "text-camera" : "text-on-camera"}>
                {name}
              </TagGroup.ItemLabel>
            </TagGroup.Item>
          ))}
        </TagGroup.List>
      </TagGroup>
      {/* Keep the space for both controls on Original so the preview does not move.
          The inset keeps the thumb out of the Android back gesture area at the screen edges. */}
      <View
        className={slider ? "px-6" : "px-6 opacity-0"}
        accessibilityElementsHidden={!slider}
        importantForAccessibility={slider ? "auto" : "no-hide-descendants"}
        pointerEvents={slider ? "auto" : "none"}
      >
        <Slider
          minValue={0}
          maxValue={1}
          step={0.01}
          value={intensity}
          isDisabled={isApplying || !slider}
          onChange={(next) => {
            if (typeof next === "number") onChange({ ...settings, intensity: next });
          }}
        >
          <View className="flex-row justify-between">
            <Typography className="text-on-camera">{label}</Typography>
            <Slider.Output>
              <Typography className="text-on-camera">{value}</Typography>
            </Slider.Output>
          </View>
          <Slider.Track className="bg-camera-control">
            <Slider.Fill className="bg-on-camera" />
            {/* The default slider role overrides the adjustable trait on iOS. */}
            <Slider.Thumb
              accessible
              role={undefined}
              accessibilityRole="adjustable"
              accessibilityLabel={label}
              accessibilityValue={{ text: value }}
              accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
              onAccessibilityAction={({ nativeEvent: { actionName } }) => {
                if (actionName === "increment" || actionName === "decrement") {
                  onChange({ ...settings, intensity: stepIntensity(intensity, actionName) });
                }
              }}
            />
          </Slider.Track>
        </Slider>
      </View>
      <Typography
        className="text-on-camera"
        accessibilityElementsHidden={helper === null}
        importantForAccessibility={helper === null ? "no-hide-descendants" : "auto"}
      >
        {helper ?? " "}
      </Typography>
      <ControlField
        className={shadow.visible ? "" : "opacity-0"}
        accessible={shadow.visible}
        focusable={shadow.visible}
        accessibilityElementsHidden={!shadow.visible}
        importantForAccessibility={shadow.visible ? "auto" : "no-hide-descendants"}
        pointerEvents={shadow.visible ? "auto" : "none"}
        accessibilityRole="switch"
        accessibilityLabel={shadow.label}
        accessibilityHint={shadow.description}
        accessibilityState={{ checked: removeShadows, disabled: isApplying }}
        isSelected={removeShadows}
        isDisabled={isApplying || !shadow.visible}
        onSelectedChange={(next) => onChange({ ...settings, removeShadows: next })}
      >
        {/* Only the field can get focus. The indicator puts its props on a view, not on the switch. */}
        <View className="flex-1" pointerEvents="none" aria-hidden>
          <Label accessible={false} focusable={false} aria-hidden>
            <Label.Text className="text-on-camera" accessible={false} aria-hidden>
              {shadow.label}
            </Label.Text>
          </Label>
          <Description className="text-on-camera" accessible={false} aria-hidden>
            {shadow.description}
          </Description>
        </View>
        <ControlField.Indicator pointerEvents="none" aria-hidden>
          <Switch accessible={false} focusable={false} aria-hidden />
        </ControlField.Indicator>
      </ControlField>
      {__DEV__ && picture ? (
        <Typography className="text-xs text-on-camera">{`Preview: ${Math.round(picture.ms)} ms`}</Typography>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          variant="ghost"
          className={`${ROW_BUTTON} bg-camera-control`}
          isDisabled={isApplying}
          onPress={onCancel}
        >
          <Button.Label className="text-on-camera">Cancel</Button.Label>
        </Button>
        <Button
          variant="ghost"
          className={`${ROW_BUTTON} bg-on-camera`}
          isDisabled={isApplying}
          onPress={onApply}
        >
          {isApplying ? <Spinner size="sm" /> : null}
          <Button.Label className="text-camera">Apply to all pages</Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}
