import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import AlignLeft from 'lucide-react-native/icons/align-left';
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import ArrowDownLeft from 'lucide-react-native/icons/arrow-down-left';
import ArrowLeftRight from 'lucide-react-native/icons/arrow-left-right';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right';
import Ban from 'lucide-react-native/icons/ban';
import Banknote from 'lucide-react-native/icons/banknote';
import Bell from 'lucide-react-native/icons/bell';
import Building2 from 'lucide-react-native/icons/building-2';
import Calendar from 'lucide-react-native/icons/calendar';
import Camera from 'lucide-react-native/icons/camera';
import ChartNoAxesColumn from 'lucide-react-native/icons/chart-no-axes-column';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import CircleAlert from 'lucide-react-native/icons/circle-alert';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import CircleHelp from 'lucide-react-native/icons/circle-help';
import Clock from 'lucide-react-native/icons/clock';
import Coffee from 'lucide-react-native/icons/coffee';
import Cookie from 'lucide-react-native/icons/cookie';
import Copy from 'lucide-react-native/icons/copy';
import CreditCard from 'lucide-react-native/icons/credit-card';
import CupSoda from 'lucide-react-native/icons/cup-soda';
import Droplets from 'lucide-react-native/icons/droplets';
import EllipsisVertical from 'lucide-react-native/icons/ellipsis-vertical';
import ExternalLink from 'lucide-react-native/icons/external-link';
import Eye from 'lucide-react-native/icons/eye';
import EyeOff from 'lucide-react-native/icons/eye-off';
import Home from 'lucide-react-native/icons/home';
import ImageIcon from 'lucide-react-native/icons/image';
import KeyRound from 'lucide-react-native/icons/key-round';
import Link2 from 'lucide-react-native/icons/link-2';
import Lock from 'lucide-react-native/icons/lock';
import Mail from 'lucide-react-native/icons/mail';
import Menu from 'lucide-react-native/icons/menu';
import Minus from 'lucide-react-native/icons/minus';
import Pencil from 'lucide-react-native/icons/pencil';
import Phone from 'lucide-react-native/icons/phone';
import Plus from 'lucide-react-native/icons/plus';
import QrCode from 'lucide-react-native/icons/qr-code';
import Receipt from 'lucide-react-native/icons/receipt';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import RotateCw from 'lucide-react-native/icons/rotate-cw';
import Search from 'lucide-react-native/icons/search';
import Send from 'lucide-react-native/icons/send';
import Settings from 'lucide-react-native/icons/settings';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import ShieldCheck from 'lucide-react-native/icons/shield-check';
import ShoppingBasket from 'lucide-react-native/icons/shopping-basket';
import SlidersHorizontal from 'lucide-react-native/icons/sliders-horizontal';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Store from 'lucide-react-native/icons/store';
import Tag from 'lucide-react-native/icons/tag';
import TimerOff from 'lucide-react-native/icons/timer-off';
import Trash2 from 'lucide-react-native/icons/trash-2';
import UserRound from 'lucide-react-native/icons/user-round';
import Utensils from 'lucide-react-native/icons/utensils';
import Volume2 from 'lucide-react-native/icons/volume-2';
import Wallet from 'lucide-react-native/icons/wallet';
import X from 'lucide-react-native/icons/x';
import { useAppTheme } from '@/hooks';

type LucideIcon = typeof Home;

const LUCIDE_ICON_MAP = {
  // Navegación y acciones principales requeridas por el Design System
  Home,
  AlignLeft,
  Menu,
  SlidersHorizontal,
  ArrowLeftRight,
  UserRound,
  QrCode,
  Send,
  Wallet,
  CreditCard,
  Bell,
  Lock,
  ChartNoAxesColumn,
  Settings,
  CircleHelp,
  Calendar,
  Receipt,
  Search,
  Plus,
  Check,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ArrowDown,
  ArrowDownLeft,
  ArrowUp,
  ArrowUpRight,

  // Iconos de soporte UI y comercio
  Store,
  Clock,
  Eye,
  EyeOff,
  X,
  Trash2,
  Camera,
  Image: ImageIcon,
  EllipsisVertical,
  Minus,
  CircleCheck,
  CircleAlert,
  ShieldCheck,
  Utensils,
  Coffee,
  ShoppingBasket,
  Tag,
  Droplets,
  Cookie,
  CupSoda,
  Building2,
  Banknote,
  Ban,
  Pencil,
  Phone,
  Mail,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  TimerOff,
  Volume2,
  Copy,
  KeyRound,
  Link2,
  ExternalLink,
  Sparkles,

  // Aliases kebab-case para uso uniforme y compatibilidad con datos existentes
  home: Home,
  'home-outline': Home,
  'align-left': AlignLeft,
  menu: Menu,
  'sliders-horizontal': SlidersHorizontal,
  'arrow-left-right': ArrowLeftRight,
  'user-round': UserRound,
  person: UserRound,
  'person-outline': UserRound,
  'qr-code': QrCode,
  'qr-code-outline': QrCode,
  send: Send,
  wallet: Wallet,
  'wallet-outline': Wallet,
  'credit-card': CreditCard,
  bell: Bell,
  'notifications-outline': Bell,
  lock: Lock,
  'lock-closed-outline': Lock,
  'chart-no-axes-column': ChartNoAxesColumn,
  'bar-chart': ChartNoAxesColumn,
  'bar-chart-outline': ChartNoAxesColumn,
  'stats-chart': ChartNoAxesColumn,
  settings: Settings,
  'circle-help': CircleHelp,
  calendar: Calendar,
  'calendar-outline': Calendar,
  receipt: Receipt,
  'receipt-outline': Receipt,
  search: Search,
  'search-outline': Search,
  plus: Plus,
  add: Plus,
  check: Check,
  checkmark: Check,
  'chevron-right': ChevronRight,
  'chevron-forward': ChevronRight,
  'chevron-left': ChevronLeft,
  'chevron-back': ChevronLeft,
  'chevron-down': ChevronDown,
  'arrow-down': ArrowDown,
  'arrow-down-left': ArrowDownLeft,
  'arrow-up': ArrowUp,
  'arrow-up-right': ArrowUpRight,
  store: Store,
  storefront: Store,
  'storefront-outline': Store,
  clock: Clock,
  time: Clock,
  'time-outline': Clock,
  eye: Eye,
  'eye-outline': Eye,
  'eye-off': EyeOff,
  'eye-off-outline': EyeOff,
  close: X,
  'close-circle': X,
  'trash-outline': Trash2,
  'trash-2': Trash2,
  'camera-outline': Camera,
  'ellipsis-vertical': EllipsisVertical,
  remove: Minus,
  minus: Minus,
  'checkmark-circle': CircleCheck,
  'circle-check': CircleCheck,
  'alert-circle-outline': CircleAlert,
  'circle-alert': CircleAlert,
  'shield-checkmark-outline': ShieldCheck,
  'shield-check': ShieldCheck,
  'shield-alert': ShieldAlert,
  ban: Ban,
  'timer-off': TimerOff,
  'cash-outline': Banknote,
  banknote: Banknote,
  'business-outline': Building2,
  'call-outline': Phone,
  'mail-outline': Mail,
  'water-outline': Droplets,
  'cafe-outline': Coffee,
  coffee: Coffee,
  'restaurant-outline': Utensils,
  'fast-food-outline': Utensils,
  utensils: Utensils,
  'nutrition-outline': CupSoda,
  'ice-cream-outline': Cookie,
  cookie: Cookie,
  'cube-outline': ShoppingBasket,
  'basket-outline': ShoppingBasket,
  'shopping-basket': ShoppingBasket,
  'pricetag-outline': Tag,
  tag: Tag,
  pencil: Pencil,
  'refresh-cw': RefreshCw,
  'rotate-cw': RotateCw,
  'volume-2': Volume2,
  copy: Copy,
  'key-round': KeyRound,
  'link-2': Link2,
  'external-link': ExternalLink,
  sparkles: Sparkles,
} satisfies Record<string, LucideIcon>;

export type AppIconName = keyof typeof LUCIDE_ICON_MAP;

export interface AppIconProps {
  name: AppIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function AppIcon({ name, size = 20, color, strokeWidth, style, testID }: AppIconProps) {
  const { tokens } = useAppTheme();
  const IconComponent = LUCIDE_ICON_MAP[name] ?? CircleHelp;

  const iconElement = (
    <IconComponent
      size={size}
      color={color ?? tokens.colors.textPrimary}
      strokeWidth={strokeWidth ?? tokens.icons.strokeWidth}
      style={testID ? undefined : style}
    />
  );

  if (testID) {
    return (
      <View testID={testID} style={style}>
        {iconElement}
      </View>
    );
  }

  return iconElement;
}
