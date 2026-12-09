import { Typography } from "heroui-native/text";
import { View } from "react-native";

import type { SlipStepView } from "../application/document-detail";

function Step({ position, title, detail, leavesPhone, total }: SlipStepView & { total: number }) {
  const isFirst = position === 1;
  const isLast = position === total;
  const barAbove = isFirst ? "" : "bg-slip-ink";

  return (
    <View
      role="listitem"
      accessible
      accessibilityLabel={`Step ${position} of ${total}. ${title}. ${detail}.${
        leavesPhone ? " This step left the phone." : ""
      }`}
      className="flex-row gap-3"
    >
      <View className="w-6 items-center">
        {leavesPhone ? (
          <>
            <View className={`h-0.5 w-1 ${barAbove}`} />
            <View className="size-6 rounded-full border-4 border-slip-ink bg-marker" />
          </>
        ) : (
          <>
            <View className={`h-2 w-1 ${barAbove}`} />
            <View className="size-3 rounded-full bg-slip-ink" />
          </>
        )}
        {isLast ? null : <View className="w-1 flex-1 bg-slip-ink" />}
      </View>
      <View className={isLast ? "flex-1" : "flex-1 pb-4"}>
        <Typography weight="semibold" className="text-slip-ink">
          {title}
        </Typography>
        <Typography type="body-sm" className="text-slip-ink-secondary">
          {detail}
        </Typography>
      </View>
    </View>
  );
}

export function RoutingSlip({
  steps,
  closingLine,
}: {
  steps: SlipStepView[];
  closingLine: string;
}) {
  // With no steps there is no evidence for the line at the bottom.
  if (steps.length === 0) return null;

  return (
    <View className="gap-4 rounded-md bg-slip-paper p-5">
      <Typography type="h4" role="heading" className="text-slip-ink">
        Where this scan went
      </Typography>
      <View role="list">
        {steps.map((step) => (
          <Step key={step.position} {...step} total={steps.length} />
        ))}
      </View>
      <Typography weight="bold" className="self-start bg-marker px-1 text-on-marker">
        {closingLine}
      </Typography>
    </View>
  );
}
