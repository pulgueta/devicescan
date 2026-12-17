import { Button } from "heroui-native/button";
import { Dialog } from "heroui-native/dialog";
import { ScrollView } from "react-native";

import type { Lens } from "../application/lenses";
import type { Light } from "../application/scan-camera";
import type { TimerSeconds } from "../application/shutter";

export function LightButton({ light, cycle }: { light: Light; cycle: () => void }) {
  return (
    <Button
      variant="ghost"
      className="h-auto min-h-12 rounded-full bg-camera-control py-2"
      accessibilityRole="button"
      accessibilityLabel="Light"
      accessibilityValue={{ text: light.mode === "Auto" && light.isOn ? "Auto, on" : light.mode }}
      onPress={cycle}
    >
      <Button.Label accessible={false} className="text-on-camera">
        Light: {light.mode}
      </Button.Label>
    </Button>
  );
}

export function TimerButton({
  seconds,
  cycle,
  disabled,
}: {
  seconds: TimerSeconds;
  cycle: () => void;
  disabled: boolean;
}) {
  return (
    <Button
      variant="ghost"
      className="h-auto min-h-12 rounded-full bg-camera-control py-2"
      accessibilityRole="button"
      accessibilityLabel="Timer"
      accessibilityValue={{ text: seconds === 0 ? "Off" : `${seconds} seconds` }}
      isDisabled={disabled}
      onPress={cycle}
    >
      <Button.Label accessible={false} className="text-on-camera">
        Timer: {seconds === 0 ? "Off" : `${seconds} s`}
      </Button.Label>
    </Button>
  );
}

export function LensButton({
  lenses,
  lens,
  open,
  setOpen,
  select,
  disabled,
}: {
  lenses: Lens[];
  lens: Lens;
  open: boolean;
  setOpen: (open: boolean) => void;
  select: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <Dialog isOpen={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild disabled={disabled}>
        <Button
          variant="ghost"
          className="h-auto min-h-12 rounded-full bg-camera-control py-2"
          accessibilityRole="button"
          accessibilityLabel="Lens"
          accessibilityValue={{ text: lens.name }}
          isDisabled={disabled}
        >
          <Button.Label accessible={false} className="text-on-camera">
            Lens: {lens.name}
          </Button.Label>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content className="max-h-[85%] gap-3">
          <Dialog.Close accessibilityLabel="Close" />
          <Dialog.Title>Lens</Dialog.Title>
          <ScrollView contentContainerClassName="gap-2">
            {lenses.map(({ id, name }) => (
              <Button
                key={id}
                variant={id === lens.id ? "primary" : "secondary"}
                className="h-auto min-h-12 py-2"
                accessibilityRole="button"
                accessibilityLabel={name}
                accessibilityState={{ selected: id === lens.id }}
                onPress={() => {
                  select(id);
                  setOpen(false);
                }}
              >
                <Button.Label accessible={false} className="shrink text-center">
                  {name}
                </Button.Label>
              </Button>
            ))}
          </ScrollView>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog>
  );
}
