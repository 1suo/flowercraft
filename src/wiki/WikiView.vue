<template>
  <section class="wiki-view">
    <aside class="wiki-index">
      <div class="wiki-search">
        <Search :size="15" class="text-dark-400" />
        <input
          v-model="query"
          class="wiki-search-input"
          type="search"
          placeholder="Search wiki"
          aria-label="Search wiki"
        />
      </div>

      <div class="wiki-highlights">
        <div v-for="item in highlights" :key="item.label" class="wiki-highlight">
          <span>{{ item.label }}</span>
          <strong>{{ item.value }}</strong>
        </div>
      </div>

      <nav class="wiki-section-list" aria-label="Wiki sections">
        <button
          v-for="section in filteredSections"
          :key="section.id"
          :class="['wiki-section-button', { active: section.id === activeSection.id }]"
          type="button"
          @click="selectSection(section.id)"
        >
          <span>{{ section.title }}</span>
          <small>{{ section.summary }}</small>
        </button>
      </nav>
    </aside>

    <article class="wiki-article custom-scrollbar">
      <div v-if="filteredSections.length === 0" class="wiki-empty">
        <BookOpen :size="28" />
        <p>No wiki sections match this search.</p>
      </div>

      <template v-else>
        <header class="wiki-article-header">
          <div class="wiki-kicker">
            <BookOpen :size="16" />
            <span>Flowercraft Wiki</span>
          </div>
          <h1>{{ activeSection.title }}</h1>
          <p>{{ activeSection.summary }}</p>
          <div class="wiki-tags">
            <span v-for="tag in activeSection.tags" :key="tag">#{{ tag }}</span>
          </div>
        </header>

        <div class="wiki-body">
          <template v-for="(block, index) in activeSection.blocks" :key="`${activeSection.id}-${index}`">
            <p v-if="block.type === 'p'" class="wiki-paragraph">{{ block.text }}</p>

            <ul v-else-if="block.type === 'list'" class="wiki-list">
              <li v-for="item in block.items" :key="item">{{ item }}</li>
            </ul>

            <div v-else-if="block.type === 'note'" class="wiki-note">
              <Info :size="17" />
              <p>{{ block.text }}</p>
            </div>

            <div v-else-if="block.type === 'table'" class="wiki-table-wrap">
              <table class="wiki-table">
                <thead>
                  <tr>
                    <th v-for="column in block.columns" :key="column">{{ column }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, rowIndex) in block.rows" :key="rowIndex">
                    <td v-for="(cell, cellIndex) in row" :key="`${rowIndex}-${cellIndex}`">{{ cell }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>
      </template>
    </article>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { BookOpen, Info, Search } from 'lucide-vue-next'

const props = defineProps({
  sections: {
    type: Array,
    required: true
  },
  highlights: {
    type: Array,
    default: () => []
  }
})

const query = ref('')
const selectedId = ref(props.sections[0]?.id || '')

const normalizedQuery = computed(() => query.value.trim().toLowerCase())

const sectionText = (section) => [
  section.title,
  section.summary,
  ...(section.tags || []),
  ...(section.blocks || []).flatMap((block) => {
    if (block.text) return [block.text]
    if (block.items) return block.items
    if (block.rows) return block.rows.flat()
    return []
  })
].join(' ').toLowerCase()

const filteredSections = computed(() => {
  if (!normalizedQuery.value) return props.sections
  return props.sections.filter((section) => sectionText(section).includes(normalizedQuery.value))
})

const activeSection = computed(() => (
  filteredSections.value.find((section) => section.id === selectedId.value)
  || filteredSections.value[0]
  || props.sections[0]
))

const selectSection = (id) => {
  selectedId.value = id
}

watch(filteredSections, (sections) => {
  if (!sections.some((section) => section.id === selectedId.value)) {
    selectedId.value = sections[0]?.id || props.sections[0]?.id || ''
  }
})
</script>

<style scoped>
.wiki-view {
  @apply h-full min-h-0 grid grid-cols-1 lg:grid-cols-[22rem_minmax(0,1fr)] bg-void text-white;
}

.wiki-index {
  @apply min-h-0 border-b lg:border-b-0 lg:border-r border-glass-border bg-substrate/80 p-4 flex flex-col gap-4 overflow-hidden;
}

.wiki-search {
  @apply h-10 flex items-center gap-2 rounded-lg border border-glass-border bg-white/5 px-3 shrink-0;
}

.wiki-search-input {
  @apply min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-dark-500 outline-none;
}

.wiki-highlights {
  @apply grid grid-cols-1 gap-2 shrink-0;
}

.wiki-highlight {
  @apply rounded-lg border border-white/5 bg-white/[0.03] p-3;
}

.wiki-highlight span {
  @apply block text-[9px] uppercase text-primary-500;
}

.wiki-highlight strong {
  @apply mt-1 block text-[11px] leading-relaxed text-dark-200 font-normal;
}

.wiki-section-list {
  @apply min-h-0 flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-2 pr-1;
}

.wiki-section-button {
  @apply w-full rounded-lg border border-transparent bg-white/[0.03] p-3 text-left transition-colors hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70;
}

.wiki-section-button.active {
  @apply border-primary-500/50 bg-primary-500/10;
}

.wiki-section-button span {
  @apply block text-xs uppercase text-white;
}

.wiki-section-button small {
  @apply mt-1 block text-[10px] leading-relaxed text-dark-400;
}

.wiki-article {
  @apply min-h-0 overflow-y-auto px-5 py-5 sm:px-8 lg:px-10 lg:py-8;
}

.wiki-article-header {
  @apply max-w-4xl border-b border-glass-border pb-6;
}

.wiki-kicker {
  @apply mb-4 flex items-center gap-2 text-[10px] uppercase text-primary-500;
}

.wiki-article-header h1 {
  @apply text-2xl sm:text-3xl font-normal uppercase text-white;
}

.wiki-article-header p {
  @apply mt-3 max-w-3xl text-sm leading-6 text-dark-300;
}

.wiki-tags {
  @apply mt-4 flex flex-wrap gap-2;
}

.wiki-tags span {
  @apply rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] text-dark-300;
}

.wiki-body {
  @apply max-w-4xl space-y-5 py-6;
}

.wiki-paragraph {
  @apply text-sm leading-7 text-dark-200;
}

.wiki-list {
  @apply space-y-2 pl-4 text-sm leading-6 text-dark-200;
}

.wiki-list li {
  @apply list-disc pl-1;
}

.wiki-note {
  @apply flex gap-3 rounded-lg border border-primary-500/20 bg-primary-500/10 p-4 text-sm leading-6 text-dark-100;
}

.wiki-note svg {
  @apply mt-1 shrink-0 text-primary-500;
}

.wiki-table-wrap {
  @apply overflow-x-auto rounded-lg border border-glass-border;
}

.wiki-table {
  @apply w-full min-w-[36rem] border-collapse text-left text-xs;
}

.wiki-table th {
  @apply border-b border-glass-border bg-white/[0.04] px-3 py-2 uppercase text-primary-500 font-normal;
}

.wiki-table td {
  @apply border-b border-white/5 px-3 py-3 align-top leading-5 text-dark-200;
}

.wiki-table tr:last-child td {
  @apply border-b-0;
}

.wiki-empty {
  @apply h-full min-h-[20rem] flex flex-col items-center justify-center gap-3 text-dark-400;
}

@media (max-width: 1023px) {
  .wiki-index {
    max-height: 42dvh;
  }
}
</style>
