import * as SecureStore from 'expo-secure-store';
import { secureSupabaseStorage } from '@/services/supabase/secureStorage';
import { useUiStore } from '@/stores';

describe('Aislamiento de sesión y almacenamiento cifrado', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useUiStore.getState().clearSession();
  });

  it('limpia por completo announcedChargeIds, lastChargeMode y turno al cerrar sesión', () => {
    const store = useUiStore.getState();
    store.setAuthenticatedUser({
      id: 'merchant-a',
      email: 'a@nemipay.mx',
      displayName: 'Comercio A',
    });
    store.setShiftActive(true);
    store.setLastChargeMode('products');
    store.markChargeAnnounced('chg-123');

    expect(useUiStore.getState().hasAnnouncedCharge('chg-123')).toBe(true);

    useUiStore.getState().clearSession();
    const after = useUiStore.getState();

    expect(after.authenticatedUser).toBeNull();
    expect(after.sessionStatus).toBe('unauthenticated');
    expect(after.shiftActive).toBe(false);
    expect(after.lastChargeMode).toBe('free_amount');
    expect(after.announcedChargeIds).toEqual({});
    expect(after.hasAnnouncedCharge('chg-123')).toBe(false);
  });

  it('fragmenta y reconstruye sesiones grandes en expo-secure-store en nativo', async () => {
    const largeToken = JSON.stringify({
      access_token: 'a'.repeat(2400),
      refresh_token: 'r'.repeat(1800),
      user: { id: 'merchant-1' },
    });

    await secureSupabaseStorage.setItem('sb-session', largeToken);
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('sb-session.__c0', expect.any(String));
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      'sb-session',
      expect.stringMatching(/^__nemipay_chunks__:/)
    );

    const restored = await secureSupabaseStorage.getItem('sb-session');
    expect(restored).toBe(largeToken);

    await secureSupabaseStorage.removeItem('sb-session');
    expect(await secureSupabaseStorage.getItem('sb-session')).toBeNull();
  });
});
