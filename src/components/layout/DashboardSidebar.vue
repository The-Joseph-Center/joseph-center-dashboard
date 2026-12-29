<!-- This dashboard is no longer synced from pws-dashboard-template — it was
     forked for The Joseph Center. Edits here do not need mirroring anywhere,
     and nothing will overwrite them at scaffold time. -->
<script setup lang="ts">
import { useAuthStore } from '@/stores/useAuthStore';
import { useMyCardStore } from '@/stores/useMyCardStore';
import { useDutiesStore } from '@/stores/useDutiesStore';
import { sillyAvatar } from '@/lib/avatar';
import type { Capability } from '@/lib/capabilities';
import { ref, computed, onMounted } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import {
  FileText,
  LayoutDashboard,
  BarChart3,
  Users,
  MessageSquare,
  Inbox,
  ClipboardList,
  Mail,
  HandCoins,
  Megaphone,
  PenLine,
  Send,
  Mic,
  CreditCard,
  LogOut,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  ListChecks,
  Landmark,
  HeartHandshake,
  Hash,
  Camera,
  Images,
  BookImage,
  ChevronDown,
  Eye,
  Calculator,
} from 'lucide-vue-next';
import config from '@/config/dashboard';
import { switchViewAs } from '@/lib/viewAsSession';

defineProps<{ mobileOpen: boolean }>();
const emit = defineEmits<{ (e: 'toggle-mobile'): void }>();

const route = useRoute();
const auth = useAuthStore();

// The staff photo already uploaded on the Staff page, reused here so the person
// signed in sees themselves rather than a grey silhouette. Falls back to a
// drawn character keyed to their login — see lib/avatar.
const myCard = useMyCardStore();
const duties = useDutiesStore();
onMounted(() => {
  myCard.load();
  // Only ask if the capability is there at all; otherwise the link is already
  // hidden and the request would be answered with a denial.
  if (auth.can('duties')) duties.load();
});
const avatarSrc = computed(() =>
  myCard.card?.imageUrl
    ? `${myCard.card.imageUrl}?w=96&h=96&fit=crop&crop=focalpoint&auto=format`
    : sillyAvatar(auth.email || auth.displayName)
);
const collapsed = ref(false);
const darkMode = ref(false);

function doLogout() {
  auth.signOut();
}

function toggleDarkMode() {
  darkMode.value = !darkMode.value;
  document.documentElement.setAttribute('data-theme', darkMode.value ? 'dark' : 'light');
}

type SectionId = 'start' | 'content' | 'website' | 'giving' | 'admin' | 'help';

interface NavItem {
  to: string; label: string; icon: unknown; capability: Capability;
  section: SectionId;
  /**
   * An extra condition beyond the capability. Only Duties uses one: holding the
   * capability lets you open the page, but whether there is anything on it
   * depends on data, so the link waits for an answer rather than leading
   * somewhere empty.
   */
  when?: () => boolean;
}

/**
 * Sections, in order. Untitled ones sit above and below the rest without a
 * heading: what everyone uses goes first, and Support goes last.
 *
 * Grouped by what the person is doing rather than by who holds it, so a
 * section means the same thing to everyone who sees it.
 */
const SECTIONS: { id: SectionId; title: string | null }[] = [
  { id: 'start', title: null },
  { id: 'content', title: 'Social & content' },
  { id: 'website', title: 'Website' },
  { id: 'giving', title: 'Giving' },
  { id: 'admin', title: 'Admin' },
  { id: 'help', title: null },
];

/**
 * Headings appear only for someone with more links than this. Front Desk and
 * the program directors see four or five links, and a heading over each would
 * make a short list look long. Leadership and the content team see 13–21.
 */
const HEADINGS_ABOVE = 8;

// Every item declares what it needs. The matching Function enforces the same
// capability, so hiding an item is a courtesy rather than the control.
const ALL_NAV: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, capability: 'myCard', section: 'start' },
  // Second, because it is the one tool every staff member has and the one most
  // of them will ever use: the stories worth posting happen on the floor.
  { to: '/story', label: 'Send a story', icon: Camera, capability: 'postBrief', section: 'start' },
  // Up top rather than in a section of one: for most of the people who have
  // it, the inbox is the reason they open the dashboard.
  { to: '/submissions', label: 'Submissions', icon: Inbox, capability: 'submissions', section: 'start' },

  // Where the briefs from "Send a story" wait to be built into posts.
  { to: '/story/queue', label: 'Story queue', icon: Images, capability: 'content', section: 'content' },
  // The fallback when no story came in: photos to post any time.
  { to: '/library', label: 'Photo library', icon: BookImage, capability: 'content', section: 'content' },
  { to: '/blog', label: 'Blog', icon: PenLine, capability: 'content', section: 'content' },
  { to: '/newsletter', label: 'Newsletter', icon: Send, capability: 'newsletter', section: 'content' },
  { to: '/numbers', label: 'Program numbers', icon: Calculator, capability: 'programStats', section: 'content' },
  // The reference you open while writing rather than a place that publishes.
  { to: '/social', label: 'Social cheat sheet', icon: Hash, capability: 'content', section: 'content' },
  { to: '/coffee-chat-invite', label: 'Coffee Chat invite', icon: Mic, capability: 'coffeeChatInvite', section: 'content' },

  // The live figures and the finished months are the same question asked over
  // two timescales, so they stay together.
  { to: '/analytics', label: 'Analytics', icon: BarChart3, capability: 'analytics', section: 'website' },
  { to: '/reports', label: 'Monthly reports', icon: FileText, capability: 'analytics', section: 'website' },
  { to: '/banner', label: 'Site banner', icon: Megaphone, capability: 'banners', section: 'website' },
  { to: '/forms', label: 'Seasonal forms', icon: ClipboardList, capability: 'formsAdmin', section: 'website' },
  { to: '/staff', label: 'Staff', icon: Users, capability: 'staffAdmin', section: 'website' },

  { to: '/giving', label: 'Year-end giving', icon: HandCoins, capability: 'taxData', section: 'giving' },
  { to: '/giving/other', label: 'Other giving', icon: Landmark, capability: 'taxData', section: 'giving' },
  { to: '/giving/thank-you', label: 'Thank-yous', icon: HeartHandshake, capability: 'taxData', section: 'giving' },
  { to: '/letters', label: 'Letters', icon: Mail, capability: 'letterQueue', section: 'giving' },

  { to: '/duties', label: 'Duties', icon: ListChecks, capability: 'duties', section: 'admin', when: () => duties.available === true },
  { to: '/billing', label: 'Billing', icon: CreditCard, capability: 'billing', section: 'admin' },
  { to: '/access', label: 'Access', icon: ShieldCheck, capability: 'access', section: 'admin' },

  { to: '/support', label: 'Support', icon: MessageSquare, capability: 'support', section: 'help' },
];

const navItems = computed(() =>
  ALL_NAV.filter((i) => auth.can(i.capability) && (i.when ? i.when() : true))
);

const showHeadings = computed(() => navItems.value.length > HEADINGS_ABOVE);

// Folded sections, remembered on this device. Folding is how someone with
// twenty links keeps only the ones they use day to day.
const FOLD_KEY = 'jc-nav-folded';
function readFolded(): SectionId[] {
  try {
    const v = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
const folded = ref<SectionId[]>(readFolded());
function toggleSection(id: SectionId) {
  folded.value = folded.value.includes(id)
    ? folded.value.filter((f) => f !== id)
    : [...folded.value, id];
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(folded.value)); } catch { /* private mode */ }
}

const sections = computed(() =>
  SECTIONS.map((sec) => {
    const items = navItems.value.filter((i) => i.section === sec.id);
    const hasActive = items.some((i) => i.to === route.path);
    // Headings and folding are for the long list in the full-width sidebar.
    // The page you are on never hides, so a folded section still shows where
    // you are.
    const titled = !!sec.title && showHeadings.value && !collapsed.value;
    const isFolded = titled && folded.value.includes(sec.id);
    return {
      ...sec,
      titled,
      isFolded,
      items: isFolded ? items.filter((i) => i.to === route.path) : items,
      count: items.length,
      hasActive,
    };
  }).filter((sec) => sec.count > 0)
);

// View as (lib/viewAs.ts). Listed only for the Web Developer; picking a role
// reloads the dashboard as that role.
function onViewAs(e: Event) {
  const id = (e.target as HTMLSelectElement).value;
  if (id) switchViewAs(id);
}
</script>

<template>
  <aside
    class="sidebar"
    :class="{
      'sidebar--collapsed': collapsed,
      'sidebar--mobile-open': mobileOpen,
    }"
  >
    <!-- Brand header -->
    <div class="sidebar__brand" :class="collapsed ? 'sidebar__brand--collapsed' : ''">
      <!-- The logo sits on a light chip: its lettering is mid-green, which would
           disappear against the dark sidebar on its own. -->
      <div class="sidebar__avatar">
        <img src="/logo.png" :alt="config.clientName" class="sidebar__logo" />
      </div>
      <div v-if="!collapsed" class="sidebar__brand-text">
        <p class="sidebar__client-name">{{ config.clientName }}</p>
        <p class="sidebar__label">Dashboard</p>
      </div>
    </div>

    <!-- Nav items, in sections -->
    <nav class="sidebar__nav" :class="{ 'sidebar__nav--sectioned': showHeadings }">
      <div
        v-for="(sec, n) in sections"
        :key="sec.id"
        class="sidebar__section"
        :class="{ 'sidebar__section--divided': n > 0 && showHeadings && !sec.titled }"
      >
        <button
          v-if="sec.titled"
          type="button"
          class="sidebar__heading"
          :aria-expanded="!sec.isFolded"
          @click="toggleSection(sec.id)"
        >
          <span>{{ sec.title }}</span>
          <span v-if="sec.isFolded" class="sidebar__heading-count">{{ sec.count }}</span>
          <ChevronDown class="sidebar__heading-chevron" :class="{ 'sidebar__heading-chevron--folded': sec.isFolded }" />
        </button>
        <RouterLink
          v-for="item in sec.items"
          :key="item.to"
          :to="item.to"
          class="sidebar__link"
          :class="{
            'sidebar__link--collapsed': collapsed,
            'sidebar__link--active': route.path === item.to,
          }"
          :title="collapsed ? item.label : undefined"
          @click="emit('toggle-mobile')"
        >
          <component :is="item.icon" class="sidebar__link-icon" />
          <span v-if="!collapsed" class="sidebar__link-label">{{ item.label }}</span>
        </RouterLink>
      </div>
    </nav>

    <!-- Footer: user, dark mode, logout, collapse -->
    <div class="sidebar__footer">
      <!-- User info -->
      <div class="sidebar__user" :class="collapsed ? 'sidebar__user--collapsed' : ''">
        <div class="sidebar__user-avatar">
          <img :src="avatarSrc" :alt="auth.displayName" class="sidebar__user-img" />
        </div>
        <div v-if="!collapsed" class="sidebar__user-info">
          <p class="sidebar__user-name">{{ auth.displayName }}</p>
          <p class="sidebar__user-sub">{{ config.clientName }}</p>
        </div>
      </div>

      <!-- View as: the Web Developer only, for training. -->
      <label
        v-if="auth.viewAsRoles.length && !collapsed"
        class="sidebar__viewas"
      >
        <Eye :size="16" />
        <select class="sidebar__viewas-select" :value="auth.viewingAs?.id ?? ''" @change="onViewAs">
          <option value="" disabled>View as…</option>
          <option v-for="r in auth.viewAsRoles" :key="r.id" :value="r.id">{{ r.label }}</option>
        </select>
      </label>

      <!-- Dark mode toggle -->
      <button
        class="sidebar__action"
        :class="collapsed ? 'sidebar__action--collapsed' : ''"
        @click="toggleDarkMode"
        :title="collapsed ? (darkMode ? 'Light mode' : 'Dark mode') : undefined"
      >
        <Sun v-if="darkMode" :size="16" />
        <Moon v-else :size="16" />
        <span v-if="!collapsed">{{ darkMode ? 'Light mode' : 'Dark mode' }}</span>
      </button>

      <!-- Logout -->
      <button
        class="sidebar__action"
        :class="collapsed ? 'sidebar__action--collapsed' : ''"
        @click="doLogout()"
        :title="collapsed ? 'Log out' : undefined"
      >
        <LogOut :size="16" />
        <span v-if="!collapsed">Log out</span>
      </button>

      <!-- Collapse toggle (desktop only) -->
      <button
        class="sidebar__collapse-toggle"
        @click="collapsed = !collapsed"
        :title="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
      >
        <ChevronLeft v-if="!collapsed" :size="16" />
        <ChevronRight v-else :size="16" />
      </button>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  position: fixed;
  inset-block: 0;
  left: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  width: 208px;
  background-color: var(--color-sidebar-bg, #111827);
  flex-shrink: 0;
  transition: all 0.2s ease;
  transform: translateX(-100%);
}

@media (min-width: 640px) {
  .sidebar {
    position: relative;
    transform: translateX(0);
  }
}

.sidebar--mobile-open {
  transform: translateX(0);
}

.sidebar--collapsed {
  width: 56px;
}

/* ─── Brand ─── */
.sidebar__brand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem;
  border-bottom: 1px solid color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 15%, transparent);
  flex-shrink: 0;
  overflow: hidden;
}

.sidebar__brand--collapsed {
  padding: 1rem 0.5rem;
  justify-content: center;
}

.sidebar__avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
}

.sidebar__logo {
  width: 30px;
  height: 30px;
  object-fit: contain;
  display: block;
}

.sidebar__brand-text {
  min-width: 0;
}

.sidebar__client-name {
  color: white;
  font-weight: 600;
  font-size: 0.875rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sidebar__label {
  color: color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 70%, transparent);
  font-size: 0.75rem;
}

/* ─── Nav ─── */
.sidebar__nav {
  flex: 1;
  padding: 1rem 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  overflow-y: auto;
}

.sidebar__link {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 0.75rem;
  border-radius: 0.5rem;
  color: var(--color-sidebar-text, #9ca3af);
  font-size: 0.875rem;
  font-weight: 500;
  white-space: nowrap;
  transition: all 0.15s ease;
  text-decoration: none;
}

.sidebar__link:hover {
  color: white;
  background-color: var(--color-sidebar-hover, rgba(255, 255, 255, 0.05));
}

.sidebar__link--active {
  color: white;
  background-color: var(--color-sidebar-active, var(--color-primary));
}

.sidebar__link--active:hover {
  background-color: var(--color-sidebar-active, var(--color-primary));
}

.sidebar__link--collapsed {
  justify-content: center;
  padding: 0.625rem 0.5rem;
}

.sidebar__link-icon {
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
}

.sidebar__link-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ─── Sections ─── */
.sidebar__section {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.sidebar__nav--sectioned .sidebar__section + .sidebar__section {
  margin-top: 0.5rem;
}

.sidebar__section--divided {
  padding-top: 0.5rem;
  border-top: 1px solid color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 15%, transparent);
}

.sidebar__heading {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.375rem 0.75rem 0.25rem;
  background: none;
  border: none;
  cursor: pointer;
  color: color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 80%, transparent);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  text-align: left;
}

.sidebar__heading:hover {
  color: white;
}

.sidebar__heading > span:first-child {
  flex: 1;
}

.sidebar__heading-count {
  font-weight: 500;
  letter-spacing: 0;
  padding: 0 0.375rem;
  border-radius: 999px;
  background-color: color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 20%, transparent);
}

.sidebar__heading-chevron {
  width: 0.875rem;
  height: 0.875rem;
  transition: transform 0.15s ease;
}

.sidebar__heading-chevron--folded {
  transform: rotate(-90deg);
}

/* ─── View as ─── */
.sidebar__viewas {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0.75rem;
  color: color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 70%, transparent);
}

.sidebar__viewas-select {
  flex: 1;
  min-width: 0;
  padding: 0.25rem 0.375rem;
  border-radius: 0.375rem;
  border: 1px solid color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 30%, transparent);
  background-color: transparent;
  color: var(--color-sidebar-text, #9ca3af);
  font-size: 0.75rem;
}

.sidebar__viewas-select option {
  color: #111827;
}

/* ─── Footer ─── */
.sidebar__footer {
  border-top: 1px solid color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 15%, transparent);
  flex-shrink: 0;
}

.sidebar__user {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem;
}

.sidebar__user--collapsed {
  justify-content: center;
}

.sidebar__user-avatar {
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  background-color: color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 15%, transparent);
  overflow: hidden;
  flex-shrink: 0;
}

.sidebar__user-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.sidebar__user-info {
  flex: 1;
  min-width: 0;
}

.sidebar__user-name {
  color: white;
  font-size: 0.75rem;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sidebar__user-sub {
  color: color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 70%, transparent);
  font-size: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sidebar__action {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 0.75rem;
  background: none;
  border: none;
  cursor: pointer;
  color: color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 70%, transparent);
  font-size: 0.75rem;
  font-weight: 500;
  transition: all 0.15s ease;
}

.sidebar__action:hover {
  color: white;
  background-color: var(--color-sidebar-hover, rgba(255, 255, 255, 0.05));
}

.sidebar__action--collapsed {
  justify-content: center;
  padding: 0.625rem 0.5rem;
}

.sidebar__collapse-toggle {
  display: none;
  width: 100%;
  align-items: center;
  justify-content: center;
  padding: 0.625rem;
  background: none;
  border: none;
  border-top: 1px solid color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 15%, transparent);
  cursor: pointer;
  color: color-mix(in srgb, var(--color-sidebar-text, #9ca3af) 70%, transparent);
  transition: color 0.15s ease;
}

.sidebar__collapse-toggle:hover {
  color: white;
  background-color: var(--color-sidebar-hover, rgba(255, 255, 255, 0.05));
}

@media (min-width: 640px) {
  .sidebar__collapse-toggle {
    display: flex;
  }
}
</style>
