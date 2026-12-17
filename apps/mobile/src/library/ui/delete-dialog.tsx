import { Alert } from "heroui-native/alert";
import { Button } from "heroui-native/button";
import { Dialog } from "heroui-native/dialog";
import { useThemeColor } from "heroui-native/hooks";
import { Spinner } from "heroui-native/spinner";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ScrollView } from "react-native";

export function DeleteResult({ text, failed = false }: { text: string; failed?: boolean }) {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
  }, [text]);

  return (
    <Alert status={failed ? "danger" : "success"}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{text}</Alert.Title>
      </Alert.Content>
    </Alert>
  );
}

type Props = {
  isOpen: boolean;
  title: string;
  description: string;
  keepLabel: string;
  deleteLabel: string;
  busyLabel: string;
  error?: string | undefined;
  onClose: () => void;
  onDelete: () => Promise<void>;
};

export function DeleteDialog({
  isOpen,
  title,
  description,
  keepLabel,
  deleteLabel,
  busyLabel,
  error,
  onClose,
  onDelete,
}: Props) {
  const onDanger = useThemeColor("danger-foreground");
  const [isDeleting, setIsDeleting] = useState(false);
  // Stop a second press and the Android Back action before the next render.
  const busy = useRef(false);

  function close() {
    if (!busy.current) onClose();
  }

  async function confirm() {
    if (busy.current) return;
    busy.current = true;
    setIsDeleting(true);
    try {
      await onDelete();
    } finally {
      busy.current = false;
      setIsDeleting(false);
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay isCloseOnPress={!isDeleting} />
        <Dialog.Content isSwipeable={!isDeleting}>
          <ScrollView contentContainerClassName="gap-3">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Description>{description}</Dialog.Description>
            {error ? <DeleteResult text={error} failed /> : null}
            <Button variant="ghost" isDisabled={isDeleting} onPress={close}>
              {keepLabel}
            </Button>
            <Button
              variant="danger"
              accessibilityLabel={isDeleting ? busyLabel : deleteLabel}
              isDisabled={isDeleting}
              onPress={() => void confirm()}
            >
              {isDeleting ? (
                <Spinner size="sm" color={onDanger} accessibilityLabel={busyLabel} />
              ) : null}
              <Button.Label>{deleteLabel}</Button.Label>
            </Button>
          </ScrollView>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog>
  );
}
