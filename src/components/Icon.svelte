<script>
  import {
    Activity,
    ArrowLeftRight,
    ArrowUpRight,
    BadgeCheck,
    BriefcaseBusiness,
    ChartNoAxesCombined,
    CircleEllipsis,
    CircleQuestionMark,
    Copy,
    House,
    List,
    LogOut,
    Menu,
    Orbit,
    PiggyBank,
    RefreshCw,
    ShieldCheck,
    UserRound,
    UserRoundPlus,
    X
  } from '@lucide/svelte';

  const iconMap = {
    Activity,
    ArrowLeftRight,
    ArrowUpRight,
    BadgeCheck,
    BriefcaseBusiness,
    ChartNoAxesCombined,
    CircleEllipsis,
    CircleQuestionMark,
    Copy,
    House,
    List,
    LogOut,
    Menu,
    Orbit,
    PiggyBank,
    RefreshCw,
    ShieldCheck,
    UserRound,
    UserRoundPlus,
    X
  };

  let {
    name = 'CircleQuestionMark',
    size = 18,
    strokeWidth = 1.8,
    label,
    className = 'icon'
  } = $props();

  const IconComponent = $derived(iconMap[name] ?? CircleQuestionMark);
</script>

<IconComponent
  {size}
  {strokeWidth}
  class={className}
  aria-hidden={label ? undefined : 'true'}
  aria-label={label}
  role={label ? 'img' : undefined}
/>
