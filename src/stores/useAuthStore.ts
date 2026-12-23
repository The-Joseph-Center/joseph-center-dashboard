import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { oktaAuth, groupsFromClaims } from '@/lib/okta';
import { hasCapability, isAdmin as groupsAreAdmin, capabilitiesFor, type Capability } from '@/lib/capabilities';
import { effectiveGroups, viewAsChoices } from '@/lib/viewAs';
import { storedViewAs } from '@/lib/viewAsSession';

export const useAuthStore = defineStore('auth', () => {
  const claims = ref<Record<string, unknown> | null>(null);
  const isAuthenticated = ref(false);
  const ready = ref(false);

  const displayName = computed(
    () => (claims.value?.name as string) || (claims.value?.email as string) || 'User'
  );
  const email = computed(() => (claims.value?.email as string) || '');
  // The groups in the token, whatever View as is set to.
  const realGroups = computed(() => groupsFromClaims(claims.value ?? undefined));
  // View as, read once per load: switching roles reloads the page.
  const requested = storedViewAs();
  const view = computed(() => effectiveGroups(realGroups.value, requested));
  /** The groups everything renders from — a View as role's, when one is on. */
  const groups = computed(() => view.value.groups);
  const viewingAs = computed(() => view.value.viewingAs);
  /** Roles this account may view as. Empty for everyone but the developer. */
  const viewAsRoles = computed(() => viewAsChoices(realGroups.value));
  // Reads the same capability table the Functions enforce. This decides what to
  // render; the Functions decide what is permitted.
  const isAdmin = computed(() => groupsAreAdmin(groups.value));
  const capabilities = computed(() => capabilitiesFor(groups.value));
  const can = (c: Capability) => hasCapability(groups.value, c);

  async function refresh() {
    try {
      isAuthenticated.value = await oktaAuth.isAuthenticated();
      claims.value = isAuthenticated.value
        ? ((await oktaAuth.getUser()) as unknown as Record<string, unknown>)
        : null;
    } catch {
      isAuthenticated.value = false;
      claims.value = null;
    } finally {
      ready.value = true;
    }
  }

  async function signOut() {
    await oktaAuth.signOut();
    claims.value = null;
    isAuthenticated.value = false;
  }

  return {
    claims, isAuthenticated, ready, displayName, email, groups, realGroups, viewingAs, viewAsRoles,
    isAdmin, capabilities, can, refresh, signOut,
  };
});
