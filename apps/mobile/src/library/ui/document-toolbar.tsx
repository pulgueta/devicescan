import { Stack } from "expo-router";

export type DocumentToolbarProps = {
  onShare: () => void;
  onCrop: (() => void) | undefined;
  onFilter: (() => void) | undefined;
};

// The Android file has the Material Design 3 bars.
export function DocumentToolbar({ onShare, onCrop, onFilter }: DocumentToolbarProps) {
  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="square.and.arrow.up"
          accessibilityLabel="Share"
          onPress={onShare}
        />
      </Stack.Toolbar>
      <Stack.Toolbar>
        <Stack.Toolbar.Button
          icon="crop"
          accessibilityLabel="Crop"
          disabled={!onCrop}
          onPress={() => onCrop?.()}
        />
        <Stack.Toolbar.Button
          icon="camera.filters"
          accessibilityLabel="Filter"
          disabled={!onFilter}
          onPress={() => onFilter?.()}
        />
        <Stack.Toolbar.Button icon="signature" accessibilityLabel="Sign" />
        <Stack.Toolbar.Button icon="textformat" accessibilityLabel="Text" />
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
          <Stack.Toolbar.MenuAction icon="pencil">Rename</Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="trash" destructive>
            Delete
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
    </>
  );
}
