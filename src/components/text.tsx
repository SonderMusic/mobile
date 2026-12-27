import { Text, StyleSheet, type TextStyle } from 'react-native';
import { androidFontWeightOverride, getFontFamily } from '../utils/fonts';

export default function AppText({ style, ...props }: React.ComponentProps<typeof Text>) {
  const flatStyle: TextStyle = StyleSheet.flatten(style) ?? {};
  const fontFamily = flatStyle.fontFamily ?? getFontFamily(flatStyle.fontWeight, flatStyle.fontStyle);

  return (
    <Text
      {...props}
      style={[
        style,
        { fontFamily },
        // Android appends a `_bold`/`_italic` suffix when a weight is set, which
        // would point at a file that does not exist. Pinning the weight to
        // normal makes it load the exact file chosen above.
        androidFontWeightOverride,
      ]}
    />
  );
}
