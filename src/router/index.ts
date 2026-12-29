import { createRouter, createWebHistory } from 'vue-router';
import { LoginCallback } from '@okta/okta-vue';
import { oktaAuth, groupsFromClaims } from '@/lib/okta';
import { hasCapability, type Capability } from '@/lib/capabilities';
import { effectiveGroups } from '@/lib/viewAs';
import { storedViewAs } from '@/lib/viewAsSession';

const DashboardHome = () => import('@/pages/DashboardHome.vue');
const AnalyticsPage = () => import('@/pages/AnalyticsPage.vue');
const ReportsPage = () => import('@/pages/ReportsPage.vue');
const ProgramNumbersPage = () => import('@/pages/ProgramNumbersPage.vue');
const SupportPage = () => import('@/pages/SupportPage.vue');
const BillingPage = () => import('@/pages/BillingPage.vue');
const AccessPage = () => import('@/pages/AccessPage.vue');
const DutiesPage = () => import('@/pages/DutiesPage.vue');
const StaffAdminPage = () => import('@/pages/StaffAdminPage.vue');
const SubmissionsPage = () => import('@/pages/SubmissionsPage.vue');
const FormsAdminPage = () => import('@/pages/FormsAdminPage.vue');
const LetterQueuePage = () => import('@/pages/LetterQueuePage.vue');
const PostBriefQueuePage = () => import('@/pages/PostBriefQueuePage.vue');
const PhotoLibraryPage = () => import('@/pages/PhotoLibraryPage.vue');
const VolunteerPhotosPage = () => import('@/pages/VolunteerPhotosPage.vue');
const VolunteerUploadPage = () => import('@/pages/VolunteerUploadPage.vue');
const TaxDataPage = () => import('@/pages/TaxDataPage.vue');
const OtherGivingPage = () => import('@/pages/OtherGivingPage.vue');
const ThankYouPage = () => import('@/pages/ThankYouPage.vue');
const SocialCheatSheetPage = () => import('@/pages/SocialCheatSheetPage.vue');
const BannerPage = () => import('@/pages/BannerPage.vue');
const BlogEditorPage = () => import('@/pages/BlogEditorPage.vue');
const NewsletterPage = () => import('@/pages/NewsletterPage.vue');
const CoffeeChatInvitePage = () => import('@/pages/CoffeeChatInvitePage.vue');
const PostBriefPage = () => import('@/pages/PostBriefPage.vue');
const LoginPage = () => import('@/pages/LoginPage.vue');
const ForbiddenPage = () => import('@/pages/ForbiddenPage.vue');
const NotFound = () => import('@/pages/NotFound.vue');

const routes = [
  { path: '/', name: 'Dashboard', component: DashboardHome },
  { path: '/analytics', name: 'Analytics', component: AnalyticsPage, meta: { capability: 'analytics' } },
  { path: '/reports', name: 'Reports', component: ReportsPage, meta: { capability: 'analytics' } },
  { path: '/staff', name: 'StaffAdmin', component: StaffAdminPage, meta: { capability: 'staffAdmin' } },
  // The page needs only one readable form; which forms appear is decided per
  // form, server-side, by list-submissions.
  { path: '/submissions', name: 'Submissions', component: SubmissionsPage, meta: { capability: 'submissions' } },
  { path: '/forms', name: 'Forms', component: FormsAdminPage, meta: { capability: 'formsAdmin' } },
  { path: '/letters', name: 'Letters', component: LetterQueuePage, meta: { capability: 'letterQueue' } },
  { path: '/giving', name: 'Giving', component: TaxDataPage, meta: { capability: 'taxData' } },
  // Same capability as /giving on purpose: this is the same money, arriving
  // somewhere Stripe cannot see. Anyone trusted with the year-end totals needs
  // the channel that is missing from them.
  { path: '/giving/other', name: 'OtherGiving', component: OtherGivingPage, meta: { capability: 'taxData' } },
  // Its own route rather than a panel on /giving/other, because loading a CSV
  // is private and reversible and sending 164 emails is neither. A screen that
  // exists only to do that can insist on being read first.
  { path: '/giving/thank-you', name: 'ThankYou', component: ThankYouPage, meta: { capability: 'taxData' } },
  // Same capability as the blog: this is reference for whoever writes posts,
  // and it holds no guest data, so the bar is "can you publish" rather than
  // anything narrower.
  { path: '/social', name: 'SocialCheatSheet', component: SocialCheatSheetPage, meta: { capability: 'content' } },
  { path: '/banner', name: 'Banner', component: BannerPage, meta: { capability: 'banners' } },
  { path: '/blog', name: 'Blog', component: BlogEditorPage, meta: { capability: 'content' } },
  { path: '/newsletter', name: 'Newsletter', component: NewsletterPage, meta: { capability: 'newsletter' } },
  { path: '/numbers', name: 'ProgramNumbers', component: ProgramNumbersPage, meta: { capability: 'programStats' } },
  { path: '/coffee-chat-invite', name: 'CoffeeChatInvite', component: CoffeeChatInvitePage, meta: { capability: 'coffeeChatInvite' } },
  { path: '/story', name: 'PostBrief', component: PostBriefPage, meta: { capability: 'postBrief' } },
  { path: '/story/queue', name: 'PostBriefQueue', component: PostBriefQueuePage, meta: { capability: 'content' } },
  { path: '/library', name: 'PhotoLibrary', component: PhotoLibraryPage, meta: { capability: 'content' } },
  { path: '/library/volunteers', name: 'VolunteerPhotos', component: VolunteerPhotosPage, meta: { capability: 'content' } },
  { path: '/support', name: 'Support', component: SupportPage },
  // Admin-only. The guard below hides it; the billing Functions verify the same
  // group server-side, which is what actually protects it.
  { path: '/billing', name: 'Billing', component: BillingPage, meta: { capability: 'billing' } },
  { path: '/duties', name: 'Duties', component: DutiesPage, meta: { capability: 'duties' } },
  { path: '/access', name: 'Access', component: AccessPage, meta: { capability: 'access' } },

  // Public — no auth required.
  { path: '/login', name: 'Login', component: LoginPage, meta: { public: true } },
  { path: '/login/callback', component: LoginCallback, meta: { public: true } },
  { path: '/forbidden', name: 'Forbidden', component: ForbiddenPage, meta: { public: true } },
  // Volunteer photographers' upload page. Public: access is the secret in the
  // link's #fragment, checked by volunteer-upload on every request.
  { path: '/photos', name: 'VolunteerUpload', component: VolunteerUploadPage, meta: { public: true } },
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: NotFound, meta: { public: true } },
];

// Development-only identity view. Token Preview is unavailable on this Okta
// tenant, so this is how the groups claim gets verified at first login. Tree
// shaken out of the production bundle by the import.meta.env.DEV guard.
if (import.meta.env.DEV) {
  routes.splice(routes.length - 1, 0, {
    path: '/whoami',
    name: 'WhoAmI',
    component: () => import('@/pages/WhoAmIPage.vue'),
  } as (typeof routes)[number]);
}

const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach(async (to) => {
  if (to.meta.public) return true;

  if (!(await oktaAuth.isAuthenticated())) {
    // Remember where they were headed so the callback can return them there.
    sessionStorage.setItem('postLoginUri', to.fullPath);
    return { path: '/login' };
  }

  const needed = to.meta.capability as Capability | undefined;
  if (needed) {
    const claims = await oktaAuth.getUser().catch(() => undefined);
    // Through View as, so a page the role cannot open is refused as it would
    // be for them rather than shown because the presenter can open it.
    const { groups } = effectiveGroups(
      groupsFromClaims(claims as Record<string, unknown> | undefined),
      storedViewAs()
    );
    if (!hasCapability(groups, needed)) return { path: '/forbidden' };
  }

  return true;
});

export default router;
