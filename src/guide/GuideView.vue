<template>
  <section class="guide-view custom-scrollbar">
    <header class="guide-hero">
      <div class="guide-kicker">
        <BookOpen :size="15" />
        <span>{{ title }}</span>
      </div>
      <h1>Understand the organism you are growing</h1>
      <p>
        A compact field guide to Flowercraft chemistry, ontogenesis, evolution, and
        app decisions.
      </p>
    </header>

    <div class="guide-search">
      <Search :size="15" class="text-dark-400" />
      <input
        v-model="query"
        type="search"
        placeholder="Search concepts"
        aria-label="Search guide"
      />
    </div>

    <div class="guide-highlights" aria-label="Guide highlights">
      <article v-for="item in highlights" :key="item.label" class="guide-highlight">
        <span>{{ item.label }}</span>
        <p>{{ item.value }}</p>
      </article>
    </div>

    <nav class="guide-chip-row custom-scrollbar" aria-label="Guide sections">
      <button
        v-for="section in filteredSections"
        :key="section.id"
        :class="['guide-chip', { active: activeId === section.id }]"
        type="button"
        @click="scrollToSection(section.id)"
      >
        {{ section.title }}
      </button>
    </nav>

    <div v-if="filteredSections.length === 0" class="guide-empty">
      <BookOpen :size="26" />
      <p>No guide sections match this search.</p>
    </div>

    <template v-else>
      <article
        v-for="section in filteredSections"
        :id="section.id"
        :key="section.id"
        class="guide-section"
      >
        <div class="guide-section-head">
          <span>{{ section.tags.join(' / ') }}</span>
          <h2>{{ section.title }}</h2>
          <p>{{ section.summary }}</p>
        </div>

        <div class="guide-blocks">
          <template v-for="(block, index) in section.blocks" :key="`${section.id}-${index}`">
            <p v-if="block.type === 'p'" class="guide-paragraph">{{ block.text }}</p>

            <ol v-else-if="block.type === 'steps'" class="guide-steps">
              <li v-for="item in block.items" :key="item[0]">
                <strong>{{ item[0] }}</strong>
                <span>{{ item[1] }}</span>
              </li>
            </ol>

            <div v-else-if="block.type === 'note'" class="guide-note">
              <Info :size="17" />
              <p>{{ block.text }}</p>
            </div>

            <div v-else-if="block.type === 'table'" class="guide-table-wrap">
              <table class="guide-table">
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
      </article>
    </template>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { BookOpen, Info, Search } from 'lucide-vue-next'

const props = defineProps({
  title: {
    type: String,
    required: true
  },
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
const activeId = ref(props.sections[0]?.id || '')

const normalizedQuery = computed(() => query.value.trim().toLowerCase())

const blockText = (block) => {
  if (block.text) return block.text
  if (block.items) return block.items.flat().join(' ')
  if (block.rows) return block.rows.flat().join(' ')
  return ''
}

const sectionText = (section) => [
  section.title,
  section.summary,
  ...(section.tags || []),
  ...(section.blocks || []).map(blockText)
].join(' ').toLowerCase()

const filteredSections = computed(() => {
  if (!normalizedQuery.value) return props.sections
  return props.sections.filter((section) => sectionText(section).includes(normalizedQuery.value))
})

const scrollToSection = (id) => {
  activeId.value = id
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<style scoped>
.guide-view {
  @apply h-full overflow-y-auto bg-transparent px-3 pb-6 pt-3 text-white sm:px-5;
}

.guide-hero {
  @apply rounded-2xl border border-glass-border bg-dark-900 p-4 shadow-surface;
}

.guide-kicker {
  @apply flex items-center gap-2 text-[10px] uppercase text-primary-500;
}

.guide-hero h1 {
  @apply mt-3 text-xl font-normal leading-7 text-white;
}

.guide-hero p {
  @apply mt-2 text-xs leading-5 text-dark-300;
}

.guide-search {
  @apply sticky top-0 z-20 mt-3 flex h-11 items-center gap-2 rounded-xl border border-glass-border bg-dark-950/95 px-3 shadow-surface backdrop-blur-xl;
}

.guide-search input {
  @apply min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-dark-500;
}

.guide-highlights {
  @apply mt-3 grid grid-cols-1 gap-2;
}

.guide-highlight {
  @apply rounded-xl border border-glass-border bg-dark-900 p-3;
}

.guide-highlight span {
  @apply block text-[9px] uppercase text-primary-500;
}

.guide-highlight p {
  @apply mt-1 text-[11px] leading-5 text-dark-200;
}

.guide-chip-row {
  @apply sticky top-14 z-10 -mx-3 mt-3 flex gap-2 overflow-x-auto border-y border-glass-border bg-dark-950/95 px-3 py-2 backdrop-blur-xl sm:-mx-5 sm:px-5;
}

.guide-chip {
  @apply min-h-9 shrink-0 rounded-full border border-glass-border bg-dark-900 px-3 py-2 text-[10px] text-dark-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/70;
}

.guide-chip.active {
  @apply border-primary-500/60 bg-primary-500/15 text-primary-500;
}

.guide-section {
  @apply scroll-mt-28 border-b border-glass-border py-5;
}

.guide-section-head span {
  @apply text-[9px] uppercase text-primary-500;
}

.guide-section-head h2 {
  @apply mt-2 text-lg font-normal leading-6 text-white;
}

.guide-section-head p {
  @apply mt-2 text-xs leading-5 text-dark-300;
}

.guide-blocks {
  @apply mt-4 space-y-4;
}

.guide-paragraph {
  @apply text-sm leading-7 text-dark-100;
}

.guide-steps {
  @apply space-y-2;
}

.guide-steps li {
  @apply rounded-xl border border-glass-border bg-dark-900 p-3;
}

.guide-steps strong {
  @apply block text-xs font-normal text-white;
}

.guide-steps span {
  @apply mt-1 block text-xs leading-5 text-dark-300;
}

.guide-note {
  @apply flex gap-3 rounded-lg border border-primary-500/20 bg-primary-500/10 p-3 text-xs leading-5 text-dark-100;
}

.guide-note svg {
  @apply mt-0.5 shrink-0 text-primary-500;
}

.guide-table-wrap {
  @apply overflow-x-auto rounded-lg border border-glass-border;
}

.guide-table {
  @apply w-full min-w-[32rem] border-collapse text-left text-xs;
}

.guide-table th {
  @apply border-b border-glass-border bg-white/[0.04] px-3 py-2 uppercase text-primary-500 font-normal;
}

.guide-table td {
  @apply border-b border-white/5 px-3 py-3 align-top leading-5 text-dark-200;
}

.guide-table tr:last-child td {
  @apply border-b-0;
}

.guide-empty {
  @apply flex min-h-[18rem] flex-col items-center justify-center gap-3 text-dark-400;
}
</style>
