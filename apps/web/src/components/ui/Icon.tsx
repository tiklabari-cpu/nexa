/**
 * Icon — the panel's one icon set.
 *
 * The panel used to draw its icons with Unicode shapes and emoji (▤ ◈ ✦ ⚙ 📷).
 * Each font draws those differently, their sizes and weights do not match, and
 * emoji bring their own colours. That made the panel look improvised. Every
 * icon now comes from one line set (lucide: a 24 px grid and a single stroke
 * width), named here by what it means rather than by how it looks. Data that
 * names an icon (the rail, the palette, the channel list) holds an
 * {@link IconName}, and only this file knows which drawing that name gets.
 *
 * An icon is decoration: it is hidden from assistive technology, and the
 * control that holds it carries the accessible name.
 */
import type { ReactElement } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Ban,
  BookOpen,
  Bot,
  Braces,
  Camera,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsUpDown,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleUser,
  Clock,
  Code,
  Copy,
  CreditCard,
  Ellipsis,
  Eye,
  Flag,
  FlaskConical,
  Globe,
  Hash,
  Hourglass,
  House,
  Inbox,
  Info,
  Lock,
  Mail,
  Menu,
  MessageCircle,
  MessageCircleMore,
  MessageSquareText,
  PanelRight,
  PanelRightClose,
  Pause,
  Plus,
  Power,
  RotateCcw,
  Search,
  Send,
  Settings,
  Smartphone,
  Sparkles,
  Star,
  Target,
  ThumbsDown,
  ThumbsUp,
  Ticket,
  TicketPlus,
  Timer,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Undo2,
  UserRound,
  Users,
  UsersRound,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { cn } from './cn.js';

const ICONS = {
  // Rail and palette destinations
  home: House,
  inbox: Inbox,
  archive: Archive,
  customers: Users,
  team: UsersRound,
  playbook: BookOpen,
  reports: ChartColumn,
  billing: CreditCard,
  settings: Settings,
  developers: Braces,
  aiAgent: Bot,
  // Records and actions
  customer: UserRound,
  ticket: Ticket,
  ticketNew: TicketPlus,
  conversation: MessageSquareText,
  search: Search,
  action: Power,
  ai: Sparkles,
  // Inbox views
  mine: CircleUser,
  queued: Clock,
  unassigned: CircleDashed,
  supervised: Eye,
  solved: CircleCheck,
  // Channels
  web: Globe,
  chat: MessageCircle,
  email: Mail,
  messenger: MessageCircleMore,
  whatsapp: Smartphone,
  sms: MessageSquareText,
  instagram: Camera,
  telegram: Send,
  // Status and tone
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
  blocked: Ban,
  sandbox: FlaskConical,
  trial: Hourglass,
  leads: Target,
  trending: ArrowUpRight,
  // Controls
  close: X,
  check: Check,
  menu: Menu,
  add: Plus,
  back: ArrowLeft,
  forward: ArrowRight,
  previous: ChevronLeft,
  next: ChevronRight,
  more: Ellipsis,
  hash: Hash,
  panel: PanelRight,
  panelClose: PanelRightClose,
  transfer: ArrowLeftRight,
  copy: Copy,
  expand: ChevronDown,
  collapse: ChevronUp,
  sortAscending: ArrowUp,
  sortDescending: ArrowDown,
  sortable: ChevronsUpDown,
  trendUp: TrendingUp,
  trendDown: TrendingDown,
  pause: Pause,
  giveBack: Undo2,
  lock: Lock,
  star: Star,
  flag: Flag,
  reset: RotateCcw,
  code: Code,
  automation: Zap,
  timer: Timer,
  pending: Circle,
  thumbsUp: ThumbsUp,
  thumbsDown: ThumbsDown,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** Whether a string names an icon this set can draw. */
export function isIconName(value: string): value is IconName {
  return Object.hasOwn(ICONS, value);
}

export interface IconProps {
  name: IconName;
  /** Width and height in px; 16 suits body text, 18 the rail. */
  size?: number;
  /** Colour and spacing; the icon takes the surrounding text colour by default. */
  className?: string;
  /** Stroke width; thinner reads better at large sizes. */
  strokeWidth?: number;
}

export function Icon({ name, size = 16, className, strokeWidth = 1.75 }: IconProps): ReactElement {
  const Glyph = ICONS[name];
  return (
    <Glyph
      aria-hidden="true"
      focusable="false"
      data-icon={name}
      size={size}
      strokeWidth={strokeWidth}
      className={cn('shrink-0', className)}
    />
  );
}
