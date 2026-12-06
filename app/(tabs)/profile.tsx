import React from 'react';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { signOutSession } from '@/features/authentication/services';
import { stopShiftKeepAwake } from '@/features/payments/services/announce';
import { ProfileScreen } from '@/features/profile/components';
import { supabase } from '@/services/supabase';
import { useUiStore } from '@/stores';

export default function ProfileRoute() {
  const queryClient = useQueryClient();
  const clearSession = useUiStore((state) => state.clearSession);

  return (
    <ProfileScreen
      onBackPress={() => {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace('/(tabs)');
        }
      }}
      onOpenSetupWizardPress={() => router.push('/setup-pey')}
      onLogoutPress={async () => {
        stopShiftKeepAwake();
        try {
          await signOutSession();
        } finally {
          await queryClient.cancelQueries();
          queryClient.clear();
          void supabase.removeAllChannels();
          clearSession();
          router.replace('/(auth)/welcome');
        }
      }}
    />
  );
}
