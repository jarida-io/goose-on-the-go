/** One person as a circle: their picture, or what stands in for it when they have none. */

import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

import { GPressable } from '@/components/ui/g-pressable';
import { usePondImage } from '@/view-models/use-pond-image';

export interface MemberFaceProps {
  id: string | null;
  /** The version of their picture; null without one, undefined from a Pond that keeps none. */
  picture: string | null | undefined;
  size: number;
  /** The circle's own colour, seen behind the stand-in. */
  style?: StyleProp<ViewStyle>;
  /** Makes the circle a button of its own, named by `pressLabel`. */
  onPress?: () => void;
  pressLabel?: string;
  children: React.ReactNode;
}

/** Their name is always written beside it or on its button, so the circle says nothing itself. */
export function MemberFace({ id, picture, size, style, onPress, pressLabel, children }: MemberFaceProps) {
  const path = id && picture ? `/api/v1/profiles/${encodeURIComponent(id)}/picture?v=${encodeURIComponent(picture)}` : null;
  const { uri } = usePondImage(path, '', true);
  const face = (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }, style]}
    >
      {uri ? <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} /> : children}
    </View>
  );
  if (!onPress) return face;
  return (
    <GPressable onPress={onPress} accessibilityRole="button" accessibilityLabel={pressLabel} hitSlop={8}>
      {face}
    </GPressable>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
