<script setup lang="ts">
import { computed } from 'vue';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import OverviewGreeting from '@/components/overview/OverviewGreeting.vue';
import AttentionStrip from '@/components/overview/AttentionStrip.vue';
import MonthToDate from '@/components/overview/MonthToDate.vue';
import TutorialsWidget from '@/components/widgets/TutorialsWidget.vue';
import LinksWidget from '@/components/widgets/LinksWidget.vue';
import MyStaffCard from '@/components/MyStaffCard.vue';
import config from '@/config/dashboard';
import { useAuthStore } from '@/stores/useAuthStore';

// Site analytics is not in this map: the overview shows "this month so far"
// instead, which is the live half of what that widget showed. The full widget
// still lives on the Analytics page.
const auth = useAuthStore();

const widgetMap: Record<string, unknown> = {
  tutorials: TutorialsWidget,
  links: LinksWidget,
};

const activeWidgets = computed(() =>
  config.enabledWidgets
    .filter((w) => w in widgetMap)
    .map((w) => ({ key: w, component: widgetMap[w]! }))
);
</script>

<template>
  <DashboardLayout page-title="Dashboard">
    <OverviewGreeting />

    <!-- What is waiting comes before what is interesting: anything owed by
         this person, then their card, then the widgets. -->
    <AttentionStrip />

    <!-- The thing a staff member actually came to do sits above the widgets.
         Hidden entirely for anyone with no linked card. -->
    <MyStaffCard class="dashboard-card" hide-when-unlinked />

    <div class="dashboard-grid">
      <MonthToDate v-if="auth.can('analytics')" />
      <component
        v-for="widget in activeWidgets"
        :is="widget.component"
        :key="widget.key"
      />
    </div>
  </DashboardLayout>
</template>

<style scoped>
.dashboard-card {
  /* The card draws its own border, so it just needs the grid's gap.
     No width cap: the quote picker needs somewhere horizontal to go, and
     capping this was what forced eight quotes into a single tall column. */
  margin-bottom: 1.25rem;
}

.dashboard-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
  gap: 1.25rem;
}
</style>
