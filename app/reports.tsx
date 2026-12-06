import React from 'react';
import { router } from 'expo-router';
import { AuthRouteGuard } from '@/components/layout';
import { ReportsScreen } from '@/features/reports/components';

export default function ReportsRoute() {
  return (
    <AuthRouteGuard>
      <ReportsScreen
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
