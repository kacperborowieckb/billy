import { Button, Host } from "@expo/ui/swift-ui";
import {
  buttonStyle,
  controlSize,
  disabled as disabledModifier,
  tint,
} from "@expo/ui/swift-ui/modifiers";

import { tokens, useColors } from "../theme/theme";

interface NativeButtonProps {
  label: string;
  onPress: () => void;
  prominent?: boolean;
  disabled?: boolean;
}

export const NativeButton = ({
  label,
  onPress,
  prominent = false,
  disabled = false,
}: NativeButtonProps) => {
  const colors = useColors();
  return (
    <Host
      matchContents={{ vertical: true }}
      style={{ minHeight: tokens.size["size-touch"] }}
    >
      <Button
        label={label}
        onPress={onPress}
        modifiers={[
          buttonStyle(prominent ? "borderedProminent" : "bordered"),
          controlSize("large"),
          tint(colors.forest),
          disabledModifier(disabled),
        ]}
      />
    </Host>
  );
};
