import Crop from "@expo/material-symbols/crop.xml";
import MoreVert from "@expo/material-symbols/more_vert.xml";
import Share from "@expo/material-symbols/share.xml";
import Signature from "@expo/material-symbols/signature.xml";
import TextFields from "@expo/material-symbols/text_fields.xml";
import { HorizontalFloatingToolbar, Host, Icon, IconButton } from "@expo/ui/jetpack-compose";
import { Stack } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import { View } from "react-native";

// The actions have no feature behind them yet, thus they do nothing.
export function DocumentToolbar() {
  const [container, onContainer, primary, onPrimary] = useThemeColor([
    "surface-secondary",
    "foreground",
    "accent",
    "accent-foreground",
  ]);

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={MoreVert} accessibilityLabel="More">
          <Stack.Toolbar.MenuAction>Rename</Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction destructive>Delete</Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <View className="absolute inset-x-0 bottom-0 items-center pb-safe-offset-4">
        <Host matchContents>
          <HorizontalFloatingToolbar
            colors={{
              toolbarContainerColor: container,
              toolbarContentColor: onContainer,
              fabContainerColor: primary,
              fabContentColor: onPrimary,
            }}
          >
            <IconButton>
              <Icon source={Crop} tint={onContainer} contentDescription="Crop" />
            </IconButton>
            <IconButton>
              <Icon source={Signature} tint={onContainer} contentDescription="Sign" />
            </IconButton>
            <IconButton>
              <Icon source={TextFields} tint={onContainer} contentDescription="Text" />
            </IconButton>
            <HorizontalFloatingToolbar.FloatingActionButton>
              <Icon source={Share} contentDescription="Share" />
            </HorizontalFloatingToolbar.FloatingActionButton>
          </HorizontalFloatingToolbar>
        </Host>
      </View>
    </>
  );
}
