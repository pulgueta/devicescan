import { Stack, usePreventRemove } from "expo-router";
import { Alert } from "heroui-native/alert";
import { Button } from "heroui-native/button";
import { Description } from "heroui-native/description";
import { FieldError } from "heroui-native/field-error";
import { useThemeColor } from "heroui-native/hooks";
import { InputGroup } from "heroui-native/input-group";
import { Label } from "heroui-native/label";
import { Spinner } from "heroui-native/spinner";
import { TagGroup } from "heroui-native/tag-group";
import { Typography } from "heroui-native/text";
import { TextField } from "heroui-native/text-field";
import { useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { AccessibilityInfo, BackHandler, Keyboard, ScrollView, View } from "react-native";

import { exportDocument, readExportChoices, writeExportChoices } from "@/composition-root";

import {
  FORMATS,
  SIZES,
  choicesForFiles,
  choicesFrom,
  fieldsFrom,
  pageSizesFor,
  resultLines,
} from "../application/sheet-text";
import type { SheetFields } from "../application/sheet-text";

function ChoiceGroup<T extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <View className="gap-2">
      <Typography weight="bold">{label}</Typography>
      <TagGroup
        accessibilityLabel={label}
        selectionMode="single"
        size="lg"
        isDisabled={disabled}
        selectedKeys={[value]}
        onSelectionChange={(keys) => {
          const next = options.find(({ id }) => keys.has(id));
          if (next && next.id !== value) onChange(next.id);
        }}
      >
        <TagGroup.List>
          {options.map(({ id, label: name }) => (
            <TagGroup.Item key={id} id={id}>
              <TagGroup.ItemLabel>{name}</TagGroup.ItemLabel>
            </TagGroup.Item>
          ))}
        </TagGroup.List>
      </TagGroup>
    </View>
  );
}

type Feedback = { done: boolean; title: string; detail: string };
const FAILED = {
  done: false,
  title: "The export did not work",
  detail: "No file was made. Try again.",
};

export function ExportSheet({ id }: { id: string }) {
  const [fields, setFields] = useState<SheetFields>();
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [ms, setMs] = useState<number>();
  const busy = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const onAccent = useThemeColor("accent-foreground");
  // The Android form sheet can always close with a swipe (react-native-screens makes it hideable). A
  // prevented removal there leaves the native stack and the JS state different. Thus only iOS
  // prevents it; on Android a swipe closes the sheet and the export ends in the edit queue.
  usePreventRemove(running && process.env.EXPO_OS !== "android");

  // On Android, Back closes a form sheet also when the screen prevents its removal.
  useEffect(() => {
    if (!running) return undefined;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, [running]);

  useEffect(() => {
    void readExportChoices().then((saved) => setFields(fieldsFrom(saved)));
  }, []);

  const choices = fields ? choicesFrom(fields) : null;
  const pageSizes = fields && pageSizesFor(fields.format);

  const change = (next: SheetFields) => {
    if (busy.current) return;
    setFeedback(null);
    setMs(undefined);
    setFields(next);
  };

  const report = (message: Feedback) => {
    setFeedback(message);
    if (message.done) {
      AccessibilityInfo.announceForAccessibilityWithOptions(message.title, { queue: true });
    } else if (process.env.EXPO_OS === "ios") {
      AccessibilityInfo.announceForAccessibility(`${message.title}. ${message.detail}`);
    }
  };

  const run = async () => {
    // A second press can come before the button is disabled.
    if (!fields || !choices || busy.current) return;
    busy.current = true;
    Keyboard.dismiss();
    setRunning(true);
    setFeedback(null);
    setMs(undefined);
    try {
      await writeExportChoices(choices);
      const fileChoices = choicesForFiles(choices);
      const start = __DEV__ ? performance.now() : 0;
      const result = await exportDocument(id, fileChoices).finally(() => {
        if (__DEV__) setMs(Math.round(performance.now() - start));
      });
      report({ done: result.kind === "done", ...resultLines(result, fields.target) });
    } catch {
      report(FAILED);
    } finally {
      busy.current = false;
      setRunning(false);
    }
  };

  return (
    <ScrollView
      ref={scroll}
      className="max-h-[90vh] grow-0 bg-background"
      contentContainerClassName="gap-4 px-4 pt-6 pb-safe-offset-4 android:pt-3"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      onContentSizeChange={() => {
        if (feedback) scroll.current?.scrollToEnd({ animated: false });
      }}
    >
      {/* No swipe closes the sheet while an export runs. */}
      <Stack.Screen options={{ gestureEnabled: !running }} />
      {/* The native stack shows the grabber only on iOS. */}
      {process.env.EXPO_OS === "android" ? (
        <View className="h-1 w-8 self-center rounded-full bg-muted" />
      ) : null}
      <Typography type="h4" accessibilityRole="header">
        Export
      </Typography>
      {fields ? (
        <>
          <ChoiceGroup
            label="Format"
            options={FORMATS}
            value={fields.format}
            disabled={running}
            onChange={(format) => change({ ...fields, format })}
          />
          {pageSizes ? (
            <ChoiceGroup
              label="Page size"
              options={pageSizes}
              value={fields.pageSize}
              disabled={running}
              onChange={(pageSize) => change({ ...fields, pageSize })}
            />
          ) : (
            <Description>One image for each page.</Description>
          )}
          <ChoiceGroup
            label="Size"
            options={SIZES}
            value={fields.size}
            disabled={running}
            onChange={(size) => change({ ...fields, size })}
          />
          {fields.size === "target" ? (
            // Show no error before the person types. Export stays disabled while the field is empty.
            <TextField isDisabled={running} isInvalid={!choices && fields.target.trim() !== ""}>
              <Label>Largest file size</Label>
              <InputGroup>
                <InputGroup.Input
                  accessibilityLabel="Largest file size"
                  keyboardType="decimal-pad"
                  value={fields.target}
                  onChangeText={(target) => change({ ...fields, target })}
                />
                <InputGroup.Suffix isDecorative>
                  <Typography>MB</Typography>
                </InputGroup.Suffix>
              </InputGroup>
              <Description>From 0.1 to 100 MB.</Description>
              <FieldError>Type a number from 0.1 to 100.</FieldError>
            </TextField>
          ) : null}
          <Button isDisabled={running || !choices} onPress={() => void run()}>
            {running ? <Spinner size="sm" color={onAccent} /> : null}
            <Button.Label>Export</Button.Label>
          </Button>
        </>
      ) : (
        <Spinner />
      )}
      {feedback?.done ? (
        <View className="gap-1">
          <Typography weight="bold">{feedback.title}</Typography>
          <Typography>{feedback.detail}</Typography>
        </View>
      ) : (
        <View accessibilityLiveRegion="polite">
          {feedback ? (
            <Alert status="danger">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>{feedback.title}</Alert.Title>
                <Alert.Description>{feedback.detail}</Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}
        </View>
      )}
      {__DEV__ && ms !== undefined ? (
        <Typography className="text-xs text-muted">{`Export: ${ms} ms`}</Typography>
      ) : null}
    </ScrollView>
  );
}
