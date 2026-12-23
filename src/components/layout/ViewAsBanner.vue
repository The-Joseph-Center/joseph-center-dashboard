<script setup lang="ts">
// Shown across the top whenever View as is on (lib/viewAs.ts), so the person
// presenting can never forget whose view is on screen.
import { useRoute } from 'vue-router';
import { Eye, X } from 'lucide-vue-next';
import { useAuthStore } from '@/stores/useAuthStore';
import { switchViewAs } from '@/lib/viewAsSession';

const auth = useAuthStore();
const route = useRoute();

function onSwitch(e: Event) {
  const id = (e.target as HTMLSelectElement).value;
  if (id && id !== auth.viewingAs?.id) switchViewAs(id);
}
// Back to the same page as yourself: anything a role can open, you can too.
function exit() {
  switchViewAs(null, route.fullPath);
}
</script>

<template>
  <div v-if="auth.viewingAs" class="viewas" role="status">
    <Eye :size="16" class="viewas__icon" />
    <p class="viewas__text">
      Viewing as <strong>{{ auth.viewingAs.label }}</strong>
      <span class="viewas__who"><template v-if="auth.viewingAs.who"> ({{ auth.viewingAs.who }})</template>. What they can reach, with your data.</span>
    </p>
    <select class="viewas__select" :value="auth.viewingAs.id" aria-label="Switch role" @change="onSwitch">
      <option v-for="r in auth.viewAsRoles" :key="r.id" :value="r.id">{{ r.label }}</option>
    </select>
    <button type="button" class="viewas__exit" @click="exit">
      <X :size="14" /> Exit
    </button>
  </div>
</template>

<style scoped>
.viewas {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  padding: 0.5rem 1rem;
  background-color: #fde68a;
  color: #451a03;
  font-size: 0.8125rem;
  border-bottom: 1px solid #f59e0b;
}

.viewas__icon {
  flex-shrink: 0;
}

.viewas__text {
  flex: 1;
  min-width: 12rem;
  margin: 0;
}

.viewas__who {
  color: #78350f;
}

.viewas__select {
  padding: 0.25rem 0.375rem;
  border-radius: 0.375rem;
  border: 1px solid #b45309;
  background: #fffbeb;
  color: #451a03;
  font-size: 0.8125rem;
}

.viewas__exit {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.625rem;
  border-radius: 0.375rem;
  border: none;
  background: #451a03;
  color: #fffbeb;
  font-size: 0.8125rem;
  font-weight: 600;
  cursor: pointer;
}

.viewas__exit:hover {
  background: #78350f;
}
</style>
