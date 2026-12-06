import { router, useLocalSearchParams } from 'expo-router';
import { AuthRouteGuard } from '@/components/layout';
import { BillScreen } from '@/features/bills';

export default function BillRoute() {
  const { billId } = useLocalSearchParams<{ billId?: string | string[] }>();
  const resolvedBillId = Array.isArray(billId) ? billId[0] : billId;

  const handleBackPress = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  return (
    <AuthRouteGuard>
      {resolvedBillId ? <BillScreen billId={resolvedBillId} onBackPress={handleBackPress} /> : null}
    </AuthRouteGuard>
  );
}
