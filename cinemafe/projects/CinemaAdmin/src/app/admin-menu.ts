import { NavSection, UserRoles } from 'CinemaLib';

const ADMIN_ONLY: readonly string[] = [UserRoles.Admin];

/**
 * CinemaAdmin sidebar. Items without `titleKey` fall back to the shell's default topbar title.
 * Admin-only: the Warehouse lives in the CinemaStaff app.
 */
export const ADMIN_MENU: NavSection[] = [
  {
    items: [
      {
        icon: 'dashboard',
        labelKey: 'nav.dashboard',
        route: '/dashboard',
        titleKey: 'pageTitle.dashboard',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'bar_chart',
        labelKey: 'nav.reports',
        route: '/reports',
        titleKey: 'pageTitle.reports',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'movie',
        labelKey: 'nav.movies',
        route: '/movies',
        titleKey: 'pageTitle.movies',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'event',
        labelKey: 'nav.showtimes',
        route: '/showtimes',
        titleKey: 'pageTitle.showtimes',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'theaters',
        labelKey: 'nav.theaters',
        route: '/theaters',
        titleKey: 'pageTitle.theaters',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'group',
        labelKey: 'nav.users',
        route: '/users',
        titleKey: 'pageTitle.users',
        roles: ADMIN_ONLY,
      },
    ],
  },
  {
    titleKey: 'section.catalog',
    items: [
      {
        icon: 'category',
        labelKey: 'nav.movieTypes',
        route: '/movie-types',
        titleKey: 'pageTitle.movieTypes',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'shield',
        labelKey: 'nav.ageRestrictions',
        route: '/age-restrictions',
        titleKey: 'pageTitle.ageRestrictions',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'card_membership',
        labelKey: 'nav.memberships',
        route: '/memberships',
        titleKey: 'pageTitle.memberships',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'badge',
        labelKey: 'nav.userTypes',
        route: '/user-types',
        titleKey: 'pageTitle.userTypes',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'celebration',
        labelKey: 'nav.holidays',
        route: '/holidays',
        titleKey: 'pageTitle.holidays',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'article',
        labelKey: 'nav.news',
        route: '/news',
        titleKey: 'pageTitle.news',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'mail',
        labelKey: 'nav.templates',
        route: '/templates',
        titleKey: 'pageTitle.templates',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'sell',
        labelKey: 'nav.promotionCampaigns',
        route: '/promotion-campaigns',
        titleKey: 'pageTitle.promotionCampaigns',
        roles: ADMIN_ONLY,
      },
    ],
  },
  {
    titleKey: 'section.operations',
    items: [
      {
        icon: 'campaign',
        labelKey: 'nav.promotionPrograms',
        route: '/promotion-programs',
        titleKey: 'pageTitle.promotionPrograms',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'wallpaper',
        labelKey: 'nav.splashBanners',
        route: '/splash-banners',
        titleKey: 'pageTitle.splashBanners',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'receipt_long',
        labelKey: 'nav.invoices',
        route: '/invoices',
        titleKey: 'pageTitle.invoices',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'forum',
        labelKey: 'nav.comments',
        route: '/comments',
        titleKey: 'pageTitle.comments',
        roles: ADMIN_ONLY,
      },
      {
        icon: 'fact_check',
        labelKey: 'nav.auditLog',
        route: '/audit-log',
        titleKey: 'pageTitle.auditLog',
        roles: ADMIN_ONLY,
      },
    ],
  },
];
