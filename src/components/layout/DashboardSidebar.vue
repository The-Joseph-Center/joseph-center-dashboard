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
} from 'lucide-vue-next';
import config from '@/config/dashboard';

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

interface NavItem {
  to: string; label: string; icon: unknown; capability: Capability;
  /**
   * An extra condition beyond the capability. Only Duties uses one: holding the
   * capability lets you open the page, but whether there is anything on it
   * depends on data, so the link waits for an answer rather than leading
   * somewhere empty.
   */
  when?: () => boolean;
}

// Every item declares what it needs. The matching Function enforces the same
// capability, so hiding an item is a courtesy rather than the control.
const ALL_NAV: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, capability: 'myCard' },
  // Second, because it is the one tool every staff member has and the one most
  // of them will ever use: the stories worth posting happen on the floor.
  { to: '/story', label: 'Send a story', icon: Camera, capability: 'postBrief' },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, capability: 'analytics' },
  // Directly under Analytics: the live figures and the finished months are the
  // same question asked over two timescales.
  { to: '/reports', label: 'Monthly reports', icon: FileText, capability: 'analytics' },
  { to: '/staff', label: 'Staff', icon: Users, capability: 'staffAdmin' },
  { to: '/submissions', label: 'Submissions', icon: Inbox, capability: 'submissions' },
  { to: '/forms', label: 'Seasonal forms', icon: ClipboardList, capability: 'formsAdmin' },
  { to: '/letters', label: 'Letters', icon: Mail, capability: 'letterQueue' },
  { to: '/giving', label: 'Year-end giving', icon: HandCoins, capability: 'taxData' },
  { to: '/giving/other', label: 'Other giving', icon: Landmark, capability: 'taxData' },
  { to: '/giving/thank-you', label: 'Thank-yous', icon: HeartHandshake, capability: 'taxData' },
  { to: '/banner', label: 'Site banner', icon: Megaphone, capability: 'banners' },
  { to: '/blog', label: 'Blog', icon: PenLine, capability: 'content' },
  // Directly under Blog: same capability, and it is the reference you open
  // while writing rather than a place that publishes anything.
  // Where the briefs from "Send a story" wait to be built into posts.
  { to: '/story/queue', label: 'Story queue', icon: Images, capability: 'content' },
  // The fallback when no story came in: photos to post any time.
  { to: '/library', label: 'Photo library', icon: BookImage, capability: 'content' },
  { to: '/social', label: 'Social cheat sheet', icon: Hash, capability: 'content' },
  { to: '/newsletter', label: 'Newsletter', icon: Send, capability: 'newsletter' },
  // Next to Submissions in purpose but placed here with the other outbound
  // tools: this one sends mail, the inbox receives it.
  { to: '/coffee-chat-invite', label: 'Coffee Chat invite', icon: Mic, capability: 'coffeeChatInvite' },
  { to: '/support', label: 'Support', icon: MessageSquare, capability: 'support' },
  { to: '/billing', label: 'Billing', icon: CreditCard, capability: 'billing' },
  { to: '/duties', label: 'Duties', icon: ListChecks, capability: 'duties', when: () => duties.available === true },
  { to: '/access', label: 'Access', icon: ShieldCheck, capability: 'access' },
];

const navItems = computed(() =>
  ALL_NAV.filter((i) => auth.can(i.capability) && (i.when ? i.when() : true))
);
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

    <!-- Nav items -->
    <nav class="sidebar__nav">
      <RouterLink
        v-for="item in navItems"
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
