import React from 'react';
import { router } from 'expo-router';
import { AuthRouteGuard } from '@/components/layout';
import { PeySetupWizardScreen } from '@/features/profile/components';

export default function SetupPeyRoute() {
  return (
    <AuthRouteGuard>
      <PeySetupWizardScreen
        onBackPress={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            router.replace('/(tabs)/profile');
          }
        }}
        onGoToCollectPress={() => router.replace('/cobrar')}
        onOpenBankAccountPress={() => router.replace('/(tabs)/profile')}
      />
    </AuthRouteGuard>
  );
}
