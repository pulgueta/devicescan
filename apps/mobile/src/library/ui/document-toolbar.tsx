import { Stack } from "expo-router";

// The actions have no feature behind them yet, thus they do nothing.
// The Android file has the Material Design 3 bars.
export function DocumentToolbar() {
  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="square.and.arrow.up" accessibilityLabel="Share" />
      </Stack.Toolbar>
      <Stack.Toolbar>
        <Stack.Toolbar.Button icon="crop" accessibilityLabel="Crop" />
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
