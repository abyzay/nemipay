import React from 'react';
import { router } from 'expo-router';
import { AuthRouteGuard } from '@/components/layout';
import { CobrarScreen } from '@/features/payments/components';

export default function CobrarRoute() {
  return (
    <AuthRouteGuard>
      <CobrarScreen
        onBackPress={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            router.replace('/(tabs)');
          }
        }}
      />
    </AuthRouteGuard>
  );
}
