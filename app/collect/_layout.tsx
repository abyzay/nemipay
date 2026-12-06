import React from 'react';
import { Stack } from 'expo-router';
import { AuthRouteGuard } from '@/components/layout';

export default function CollectLayout() {
  return (
    <AuthRouteGuard>
      <Stack screenOptions={{ headerShown: false }} />
    </AuthRouteGuard>
  );
}
