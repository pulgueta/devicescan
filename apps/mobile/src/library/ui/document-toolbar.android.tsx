import Crop from "@expo/material-symbols/crop.xml";
import Filter from "@expo/material-symbols/filter.xml";
import MoreVert from "@expo/material-symbols/more_vert.xml";
import Share from "@expo/material-symbols/share.xml";
import Signature from "@expo/material-symbols/signature.xml";
import TextFields from "@expo/material-symbols/text_fields.xml";
import { HorizontalFloatingToolbar, Host, Icon, IconButton } from "@expo/ui/jetpack-compose";
import { Stack } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import { View } from "react-native";

import type { DocumentToolbarProps } from "./document-toolbar";

export function DocumentToolbar({
  onDelete,
  onShare,
  onCrop,
  onFilter,
  cropHint,
  filterHint,
}: DocumentToolbarProps) {
  const [container, onContainer, primary, onPrimary, muted] = useThemeColor([
    "surface-secondary",
    "foreground",
    "accent",
    "accent-foreground",
    "muted",
  ]);

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={MoreVert} accessibilityLabel="More">
          <Stack.Toolbar.MenuAction>Rename</Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction destructive onPress={onDelete}>
            Delete
          </Stack.Toolbar.MenuAction>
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
            <IconButton enabled={!!onCrop} onClick={() => onCrop?.()}>
              <Icon
                source={Crop}
                tint={onCrop ? onContainer : muted}
                contentDescription={cropHint ? `Crop. ${cropHint}` : "Crop"}
              />
            </IconButton>
            <IconButton enabled={!!onFilter} onClick={() => onFilter?.()}>
              <Icon
                source={Filter}
                tint={onFilter ? onContainer : muted}
                contentDescription={filterHint ? `Filter. ${filterHint}` : "Filter"}
              />
            </IconButton>
            <IconButton>
              <Icon source={Signature} tint={onContainer} contentDescription="Sign" />
            </IconButton>
            <IconButton>
              <Icon source={TextFields} tint={onContainer} contentDescription="Text" />
            </IconButton>
            <HorizontalFloatingToolbar.FloatingActionButton onPress={onShare}>
              <Icon source={Share} contentDescription="Share" />
            </HorizontalFloatingToolbar.FloatingActionButton>
          </HorizontalFloatingToolbar>
        </Host>
      </View>
    </>
  );
}
