import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppButton } from '@/components/ui';
import { useAppTheme } from '@/hooks';

export interface WelcomeActionsProps {
  onLoginPress: () => void;
  onCreateAccountPress: () => void;
  onTermsPress?: () => void;
  onPrivacyPress?: () => void;
}

export function WelcomeActions({ onLoginPress, onCreateAccountPress }: WelcomeActionsProps) {
  const { tokens } = useAppTheme();

  return (
    <View
      style={[
        styles.container,
        {
          paddingHorizontal: tokens.layout.screenHorizontalPadding,
          paddingBottom: tokens.spacing.space4,
          gap: tokens.spacing.space3,
        },
      ]}
    >
      <AppButton
        variant="primary"
        label="Iniciar sesión"
        onPress={onLoginPress}
        testID="welcome-login-button"
        style={{ borderRadius: tokens.radius.radiusFull }}
      />

      <AppButton
        variant="outlined"
        label="Comenzar"
        onPress={onCreateAccountPress}
        testID="welcome-register-button"
        style={{ borderRadius: tokens.radius.radiusFull }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
});
