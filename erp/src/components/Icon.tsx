// Table des icônes : on n'importe que celles utilisées (bundle léger).
import {
  ArrowDown, ArrowLeftRight, ArrowRight, ArrowUp, ArrowUpDown, ArrowUpRight, BadgeCheck, Banknote, Bell, BellRing, BookOpen, Bot, Box,
  Briefcase, Building, Calculator, Calendar, CalendarDays, CalendarPlus, ChartColumn, ChartLine, Check, ChevronDown, ChevronLeft,
  ChevronRight, CircleCheck, CircleDot, CirclePlus, CircleX, ClipboardCheck, ClipboardList, Clock, Coins, Command, Copy, CornerDownLeft,
  CreditCard, Database, Download, Ellipsis, ExternalLink, Eye, Factory, FileCheck, FileInput, FilePlus, FileSpreadsheet, FileText, FileUp,
  File, FlaskConical, FolderKanban, FolderOpen, Funnel, Gauge, Globe, GripVertical, Hand, HandCoins, Handshake, House, IdCard, Image, Inbox, Info,
  Kanban, Landmark, LayoutGrid, Layers, LifeBuoy, Lightbulb, ListPlus, ListTree, LoaderCircle, LogOut, Mail, Map, MapPin, Menu,
  MessageSquare, Minus, Package, PackageCheck, PackageOpen, Paperclip, Pencil, Percent, Phone, PiggyBank, Play, Plus, Printer, Receipt,
  RefreshCw, RotateCcw, Route, Save, Scale, ScanBarcode, ScrollText, Search, Send, Settings, ShieldCheck, ShoppingCart, SlidersHorizontal,
  Sparkles, SquareCheckBig, Stamp, Star, Store, Table2, Target, Timer, TrainFront, Trash, TreePalm, Triangle, TrendingDown, TrendingUp,
  Trophy, Truck, Undo2, Upload, UserPlus, UserRound, Users, Wallet, WandSparkles, Wrench, X, Zap, type LucideIcon,
  Contact, Repeat, Lock, LockOpen, Tags, Warehouse, ShieldAlert, Pause, LayoutDashboard, ChartPie, Euro, Pin, PinOff, EyeOff, Move,
  KeyRound, Palette, Type, ChartBar, ChartArea, ChartScatter, ChartColumnStacked, Columns3, ListFilter, Moon, Sun, Link2,
  ClipboardCopy, PanelRight, Maximize2, Archive, HardDriveDownload, FileJson, MessageCircle, Fingerprint, UserCog, History,
  LayoutTemplate, Hash, ArrowLeft, EllipsisVertical, CircleHelp, Rocket, Shapes, ToggleLeft, GripHorizontal, Expand, Shrink,
  CheckCheck, FileCode, LogIn, RotateCw, Columns2, Blocks, ChartNoAxesCombined, SquareKanban, Building2, Gauge as GaugeIcon,
  AlarmClock, Donut, Eraser, List, Shield,
} from "lucide-react";

const MAP: Record<string, LucideIcon> = {
  "alert-triangle": Triangle, triangle: Triangle, file: File, inbox: Inbox, "wand-sparkles": WandSparkles, "arrow-down": ArrowDown, "arrow-left-right": ArrowLeftRight, "arrow-right": ArrowRight, "arrow-up": ArrowUp,
  "arrow-up-down": ArrowUpDown, "arrow-up-right": ArrowUpRight, "badge-check": BadgeCheck, banknote: Banknote, bell: Bell,
  "bell-ring": BellRing, "book-open": BookOpen, bot: Bot, box: Box, briefcase: Briefcase, building: Building, calculator: Calculator,
  calendar: Calendar, "calendar-days": CalendarDays, "calendar-plus": CalendarPlus, "bar-chart-3": ChartColumn, "line-chart": ChartLine,
  check: Check, "chevron-down": ChevronDown, "chevron-left": ChevronLeft, "chevron-right": ChevronRight, "check-circle": CircleCheck,
  "circle-dot": CircleDot, "circle-plus": CirclePlus, "x-circle": CircleX, "clipboard-check": ClipboardCheck, "clipboard-list": ClipboardList,
  clock: Clock, coins: Coins, command: Command, copy: Copy, enter: CornerDownLeft, "credit-card": CreditCard, database: Database,
  download: Download, more: Ellipsis, "external-link": ExternalLink, eye: Eye, factory: Factory, "file-check": FileCheck,
  "file-input": FileInput, "file-plus": FilePlus, "file-spreadsheet": FileSpreadsheet, "file-text": FileText, "file-up": FileUp,
  "flask-conical": FlaskConical, "folder-kanban": FolderKanban, "folder-open": FolderOpen, filter: Funnel, gauge: Gauge, globe: Globe,
  grip: GripVertical, hand: Hand, "hand-coins": HandCoins, handshake: Handshake, home: House, "id-card": IdCard, image: Image, info: Info,
  kanban: Kanban, landmark: Landmark, grid: LayoutGrid, layers: Layers, "life-buoy": LifeBuoy, lightbulb: Lightbulb, "list-plus": ListPlus,
  "list-tree": ListTree, loader: LoaderCircle, logout: LogOut, mail: Mail, map: Map, "map-pin": MapPin, menu: Menu, message: MessageSquare,
  minus: Minus, package: Package, "package-check": PackageCheck, "package-open": PackageOpen, paperclip: Paperclip, pencil: Pencil,
  percent: Percent, phone: Phone, "piggy-bank": PiggyBank, play: Play, plus: Plus, printer: Printer, receipt: Receipt, refresh: RefreshCw,
  reset: RotateCcw, route: Route, save: Save, scale: Scale, "scan-barcode": ScanBarcode, scroll: ScrollText, search: Search, send: Send,
  settings: Settings, "shield-check": ShieldCheck, "shopping-cart": ShoppingCart, sliders: SlidersHorizontal, sparkles: Sparkles,
  "square-check": SquareCheckBig, stamp: Stamp, star: Star, store: Store, table: Table2, target: Target, timer: Timer, train: TrainFront,
  trash: Trash, palmtree: TreePalm, "trending-down": TrendingDown, "trending-up": TrendingUp, trophy: Trophy, truck: Truck, "undo-2": Undo2,
  upload: Upload, "user-plus": UserPlus, user: UserRound, users: Users, wallet: Wallet, wand: WandSparkles, wrench: Wrench, x: X, zap: Zap,
  contact: Contact, repeat: Repeat, lock: Lock, unlock: LockOpen, tags: Tags, warehouse: Warehouse, "shield-alert": ShieldAlert, pause: Pause,
  layout: LayoutDashboard, "pie-chart": ChartPie, euro: Euro, pin: Pin, "pin-off": PinOff, "eye-off": EyeOff, move: Move, key: KeyRound,
  palette: Palette, type: Type, "bar-chart-h": ChartBar, "area-chart": ChartArea, "scatter-chart": ChartScatter, "stacked-chart": ChartColumnStacked,
  columns: Columns3, "list-filter": ListFilter, moon: Moon, sun: Sun, link: Link2, "clipboard-copy": ClipboardCopy, "panel-right": PanelRight,
  maximize: Maximize2, archive: Archive, backup: HardDriveDownload, "file-json": FileJson, "message-circle": MessageCircle, fingerprint: Fingerprint,
  "user-cog": UserCog, history: History, template: LayoutTemplate, hash: Hash, "arrow-left": ArrowLeft, "more-v": EllipsisVertical,
  help: CircleHelp, rocket: Rocket, shapes: Shapes, toggle: ToggleLeft, "grip-h": GripHorizontal, expand: Expand, shrink: Shrink,
  "check-check": CheckCheck, "file-code": FileCode, login: LogIn, "rotate-cw": RotateCw, "columns-2": Columns2, blocks: Blocks,
  combo: ChartNoAxesCombined, "square-kanban": SquareKanban, "building-2": Building2, "gauge-chart": GaugeIcon,
  alarm: AlarmClock, donut: Donut, eraser: Eraser, external: ExternalLink, funnel: Funnel, "layout-dashboard": LayoutDashboard,
  "layout-grid": LayoutGrid, list: List, shield: Shield,
};

export default function Icon({ name, size = 16, className, strokeWidth = 2 }: { name?: string; size?: number; className?: string; strokeWidth?: number }) {
  const C = (name && MAP[name]) || CircleDot;
  return <C size={size} className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
}
