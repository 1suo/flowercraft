<template>
  <section
    class="fixed inset-x-0 top-[44px] bottom-[calc(56px+var(--ed-safe-bottom))] z-20 overflow-y-auto ed-scroll-y"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto w-full max-w-3xl p-2.5 sm:p-6 space-y-3.5 sm:space-y-4 pb-20 sm:pb-10">
      <!-- Screen Header & Summary Metrics -->
      <header class="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div class="min-w-0">
          <h1 class="ed-title">Lineage</h1>

        </div>

        <div class="flex flex-wrap items-center gap-1.5 shrink-0">
          <span class="ed-chip font-mono-num">
            {{ store.lineages.length }} {{ store.lineages.length === 1 ? 'specimen' : 'specimens' }}
          </span>
          <span class="ed-chip ed-chip-gold font-mono-num">
            Gen {{ highestGeneration }}
          </span>
          <span class="ed-chip ed-chip-active font-mono-num">
            {{ store.cjmState.completedCount }}/{{ store.cjmState.totalChapters }} goals
          </span>
        </div>
      </header>

      <!-- Segmented Pill Sub-Tab Navigation -->
      <div class="ed-tab-strip grid-cols-4" role="tablist" aria-label="Lineage sections">
        <button
          v-for="item in tabs"
          :key="item.id"
          type="button"
          role="tab"
          class="ed-tab-pill flex-col sm:flex-row gap-0.5 sm:gap-1.5 !py-1.5 !px-0.5 sm:!px-2.5 min-w-0 min-h-[44px] sm:min-h-[38px]"
          :aria-pressed="tab === item.id"
          :aria-selected="tab === item.id"
          @click="tab = item.id"
        >
          <svg
            viewBox="0 0 24 24"
            class="h-4 w-4 shrink-0"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            :style="{ color: tab === item.id ? 'var(--ed-emerald)' : 'currentColor' }"
            aria-hidden="true"
          >
            <path :d="item.icon" />
          </svg>
          <span class="text-[10px] min-[380px]:text-[11px] sm:text-xs leading-tight truncate max-w-full">{{ item.label }}</span>
          <span
            v-if="item.badge"
            class="hidden sm:inline-flex items-center justify-center rounded-full px-1.5 py-0 text-[10px] font-bold font-mono-num"
            :style="tab === item.id
              ? { background: 'var(--ed-emerald-tint)', color: 'var(--ed-emerald)' }
              : { background: 'var(--ed-card)', color: 'var(--ed-text-muted)' }"
          >
            {{ item.badge }}
          </span>
          <span
            v-if="item.dot"
            class="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full"
            :style="{ background: item.dot }"
            aria-hidden="true"
          />
        </button>
      </div>

      <!-- ================================================================
           TAB 1: SPECIMENS COLLECTION & EDENICA1 SEED IMPORT
           ================================================================ -->
      <div v-if="tab === 'specimens'" class="space-y-3">
        <!-- Collapsible EDENICA1 Seed Exchange Bar -->
        <div class="ed-card p-3 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="text-xs font-bold flex flex-wrap items-center gap-1.5">
                <span style="color: var(--ed-emerald)" aria-hidden="true">✦</span>
                <span>Import Shared Seed</span>
                <span class="ed-chip font-mono-num !text-[10px] !py-0">EDENICA1:</span>
              </div>
              <p class="mt-0.5 text-[11.5px]" style="color: var(--ed-text-muted)">
                Paste a seed code from another architect to clone their plant into your collection.
              </p>
            </div>
            <button
              type="button"
              class="ed-btn ed-btn-sm !min-h-[34px] shrink-0"
              :class="importOpen ? '' : 'ed-btn-lapis'"
              :aria-expanded="importOpen"
              @click="importOpen = !importOpen"
            >
              {{ importOpen ? 'Hide' : '+ Import Seed' }}
            </button>
          </div>

          <div v-if="importOpen" class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t" style="border-color: var(--ed-border)">
            <input
              v-model="seedInput"
              type="text"
              aria-label="EDENICA1 seed code"
              placeholder="Paste EDENICA1:... seed code"
              class="ed-input font-mono-num flex-1"
              @keydown.enter="onImportSeed"
            />
            <button
              type="button"
              class="ed-btn ed-btn-lapis shrink-0"
              :disabled="!seedInput.trim()"
              @click="onImportSeed"
            >
              Import Seed
            </button>
          </div>
        </div>

        <!-- Empty Collection State -->
        <div v-if="!store.lineages.length" class="ed-card p-6 text-center space-y-3">
          <div class="font-display text-lg">No specimens saved yet</div>
          <p class="text-xs max-w-md mx-auto" style="color: var(--ed-text-muted)">
            Save a plant from your Garden, create a fresh seed in the Lab, or paste an EDENICA1: seed code above.
          </p>
          <div class="flex flex-wrap items-center justify-center gap-2">
            <button type="button" class="ed-btn ed-btn-lapis" @click="uiStore.setScreen('lab')">
              Open Lab
            </button>
            <button type="button" class="ed-btn" @click="uiStore.setScreen('garden')">
              Go to Garden
            </button>
          </div>
        </div>

        <!-- Specimen Cards -->
        <div v-else class="space-y-3">
          <article
            v-for="item in specimenCards"
            :key="item.nodeId"
            class="ed-card ed-interactive-card p-3 sm:p-3.5 space-y-3"
          >
            <!-- Top Info Row: Mini Preview + Identity & Badges -->
            <div class="flex items-start gap-3">
              <SpecimenMiniPreview
                class="h-20 w-20 sm:h-24 sm:w-24 shrink-0"
                :flower="item.preview.flower"
                :pixel-width="160"
                :pixel-height="160"
                :auto-rotate="false"
                interactive
              />

              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex items-start justify-between gap-2">
                  <h2 class="font-display text-lg sm:text-xl leading-tight truncate">
                    {{ item.name }}
                  </h2>
                  <span class="ed-chip font-mono-num shrink-0">
                    Gen {{ item.generation }}
                  </span>
                </div>

                <!-- Scannable Status & Metric Badges -->
                <div class="flex flex-wrap items-center gap-1.5">
                  <span
                    v-if="item.fitnessPct != null"
                    class="ed-chip ed-chip-active font-mono-num"
                  >
                    Fit {{ item.fitnessPct }}%
                  </span>
                  <span class="ed-chip">
                    {{ item.originLabel }}
                  </span>
                  <span
                    v-if="item.isPlanted"
                    class="ed-chip ed-chip-active"
                  >
                    ● Planted
                  </span>
                  <span
                    v-if="item.isInLab"
                    class="ed-chip ed-chip-water"
                  >
                    In Lab
                  </span>
                  <span
                    v-if="item.tonDnaId != null"
                    class="ed-chip ed-chip-gold font-mono-num"
                  >
                    ✦ TON #{{ item.tonDnaId }}
                  </span>
                </div>

                <!-- Form Telemetry & Parents -->
                <p class="text-[11.5px] truncate" style="color: var(--ed-text-muted)">
                  <span v-if="item.formLabel">{{ item.formLabel }}</span>
                  <span v-if="item.formLabel && item.parentNames"> · </span>
                  <span v-if="item.parentNames">From {{ item.parentNames }}</span>
                  <span v-if="!item.formLabel && !item.parentNames">Ready to grow, breed, or plant on any terrace.</span>
                </p>
              </div>
            </div>

            <!-- Unmistakable Primary Actions -->
            <div class="grid grid-cols-1 min-[350px]:grid-cols-2 gap-1.5 sm:gap-2">
              <button
                type="button"
                class="ed-btn ed-btn-lapis !min-h-[40px] !px-2.5 w-full whitespace-nowrap"
                @click="store.openLineageInLab(item.nodeId, 18, { mode: 'breed' })"
              >
                <svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 21V12Q12 4 3 4Q3 13 12 13M12 17Q12 8 21 8Q21 17 12 17" />
                </svg>
                <span>Breed in Lab</span>
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-terracotta !min-h-[40px] !px-2.5 w-full whitespace-nowrap"
                @click="store.beginPlantingLineageInGarden(item.nodeId)"
              >
                <svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 22V10M7 14l5-5 5 5M5 22h14" />
                </svg>
                <span>Plant in Garden</span>
              </button>
            </div>

            <!-- Secondary Actions Row (All Visible, Zero Mystery Menus) -->
            <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t" style="border-color: var(--ed-border)">
              <button
                type="button"
                class="ed-btn ed-btn-sm !min-h-[34px]"
                @click="copyLineageSeed(item.nodeId)"
              >
                {{ copiedSeedId === item.nodeId ? 'Copied ✓' : 'Copy Seed' }}
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-sm !min-h-[34px]"
                title="Share EDENICA1 seed"
                @click="store.shareSeedCode(item.nodeId)"
              >
                Share
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-sm !min-h-[34px]"
                @click="openInTree(item.nodeId)"
              >
                View in Tree
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-gold ed-btn-sm !min-h-[34px]"
                :disabled="store.mintBusyNodeId === item.nodeId"
                @click="requestMint(item.nodeId)"
              >
                {{
                  store.mintBusyNodeId === item.nodeId
                    ? 'Minting…'
                    : item.tonDnaId != null
                      ? `Minted #${item.tonDnaId}`
                      : 'Mint TON'
                }}
              </button>
              <button
                v-if="store.lineages.length > 1"
                type="button"
                class="ed-btn ed-btn-danger ed-btn-sm !min-h-[34px] ml-auto"
                @click="onDeleteLineage(item.nodeId)"
              >
                {{ confirmDeleteId === item.nodeId ? 'Confirm Remove?' : 'Remove' }}
              </button>
            </div>
          </article>
        </div>
      </div>

      <!-- ================================================================
           TAB 2: PHYLOGENETIC ANCESTRY DAG TREE
           ================================================================ -->
      <div v-else-if="tab === 'tree'" class="space-y-3">
        <!-- Clear Interactive Hint Banner -->
        <div class="ed-hint-banner">
          <svg viewBox="0 0 24 24" class="h-4 w-4 shrink-0" style="color: var(--ed-emerald)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
          <span>Tap any specimen node to inspect or open in Lab. <span class="sm:hidden">Swipe horizontally to pan generations →</span></span>
        </div>

        <div class="ed-card p-3 sm:p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-lapis)">
              Phylogenetic Ancestry
            </div>
            <div class="flex flex-wrap items-center gap-2 text-[10.5px]" style="color: var(--ed-text-muted)">
              <span class="inline-flex items-center gap-1">
                <i class="inline-block h-2.5 w-2.5 rounded-full border-2" style="border-color: var(--ed-emerald); background: var(--ed-card-solid)" />
                Saved
              </span>
              <span class="inline-flex items-center gap-1">
                <i class="inline-block h-2.5 w-2.5 rounded-full" style="background: var(--ed-emerald)" />
                Selected
              </span>
              <span class="inline-flex items-center gap-1">
                <i class="inline-block h-2.5 w-2.5 rounded-full" style="background: var(--ed-gold)" />
                TON Minted
              </span>
            </div>
          </div>

          <div
            v-if="!treeGraph.nodes.length"
            class="rounded-xl p-6 text-center text-xs"
            style="background: var(--ed-card-muted); color: var(--ed-text-muted); border: 1px solid var(--ed-border)"
          >
            Breed or save specimens to build your ancestry tree.
          </div>

          <div
            v-else
            class="ed-tree-canvas ed-scroll-y w-full overflow-auto max-h-[46dvh] rounded-xl p-2"
            style="-webkit-overflow-scrolling: touch; touch-action: pan-x pan-y"
          >
            <svg
              :viewBox="`0 0 ${treeGraph.width} ${treeGraph.height}`"
              class="block w-full"
              :style="{ minWidth: `${treeGraph.width}px`, height: `${treeGraph.height}px` }"
              role="img"
              aria-label="Phylogenetic ancestry graph of saved flora specimens"
            >
              <!-- Generation Column Markers & Subtle Guides -->
              <g v-for="col in treeGraph.columns" :key="'col-' + col.gen">
                <line
                  :x1="col.x"
                  y1="24"
                  :x2="col.x"
                  :y2="treeGraph.height - 10"
                  stroke="var(--ed-border-strong)"
                  stroke-opacity="0.32"
                  stroke-width="1"
                  stroke-dasharray="3 4"
                />
                <rect
                  :x="col.x - 24"
                  y="4"
                  width="48"
                  height="16"
                  rx="8"
                  fill="var(--ed-card-solid)"
                  stroke="var(--ed-border)"
                  stroke-width="1"
                />
                <text
                  :x="col.x"
                  y="15"
                  text-anchor="middle"
                  font-size="9.5"
                  font-weight="700"
                  fill="var(--ed-text-muted)"
                >
                  Gen {{ col.gen }}
                </text>
              </g>

              <!-- Ancestor-to-Offspring Connector Curves -->
              <path
                v-for="(edge, eIdx) in treeGraph.edges"
                :key="'edge-' + eIdx"
                :d="edge.d"
                fill="none"
                :stroke="edge.highlighted ? 'var(--ed-emerald)' : 'var(--ed-gold)'"
                :stroke-opacity="edge.highlighted ? 0.95 : 0.42"
                :stroke-width="edge.highlighted ? 2.6 : 1.7"
                stroke-linecap="round"
              />

              <!-- Specimen Nodes -->
              <g
                v-for="node in treeGraph.nodes"
                :key="node.nodeId"
                class="ed-tree-node cursor-pointer"
                role="button"
                tabindex="0"
                :aria-label="`Select ${node.name}, Generation ${node.generation}`"
                @click="selectedNodeId = node.nodeId"
                @keydown.enter.prevent="selectedNodeId = node.nodeId"
                @keydown.space.prevent="selectedNodeId = node.nodeId"
              >
                <!-- Active Selection Halo -->
                <circle
                  v-if="activeTreeNodeId === node.nodeId"
                  :cx="node.x"
                  :cy="node.y"
                  r="19"
                  fill="var(--ed-emerald-tint)"
                  stroke="var(--ed-emerald)"
                  stroke-opacity="0.55"
                  stroke-width="1.4"
                />

                <!-- Generous Touch Target -->
                <circle
                  :cx="node.x"
                  :cy="node.y"
                  r="20"
                  fill="transparent"
                />

                <!-- Node Disc -->
                <circle
                  :cx="node.x"
                  :cy="node.y"
                  :r="activeTreeNodeId === node.nodeId ? 14 : 11.5"
                  :fill="node.tonDnaId != null ? 'var(--ed-gold)' : activeTreeNodeId === node.nodeId ? 'var(--ed-emerald)' : 'var(--ed-card-solid)'"
                  :stroke="node.tonDnaId != null ? 'var(--ed-gold-deep)' : 'var(--ed-emerald)'"
                  :stroke-width="activeTreeNodeId === node.nodeId ? 2.6 : 2"
                />

                <text
                  :x="node.x"
                  :y="node.y + 3.5"
                  text-anchor="middle"
                  font-size="10"
                  font-weight="800"
                  :class="node.tonDnaId != null
                    ? 'ed-tree-text-gold'
                    : activeTreeNodeId === node.nodeId
                      ? 'ed-tree-text-selected'
                      : 'ed-tree-text-default'"
                >
                  G{{ node.generation }}
                </text>

                <text
                  :x="node.x"
                  :y="node.y + 27"
                  text-anchor="middle"
                  font-size="10.5"
                  :font-weight="activeTreeNodeId === node.nodeId ? 700 : 600"
                  :fill="activeTreeNodeId === node.nodeId ? 'var(--ed-text)' : 'var(--ed-text-muted)'"
                >
                  {{ node.shortName }}
                </text>
              </g>
            </svg>
          </div>

          <!-- Dedicated Selected-Node Action Footer Bar -->
          <div
            v-if="selectedLineage"
            class="ed-card-muted p-3 space-y-2.5"
            style="border-color: var(--ed-border-strong)"
          >
            <div class="flex items-center gap-3">
              <SpecimenMiniPreview
                class="h-14 w-14 shrink-0"
                :flower="selectedPreview.flower"
                :pixel-width="120"
                :pixel-height="120"
                :auto-rotate="true"
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="font-display text-base leading-tight truncate">
                    {{ selectedLineage.name }}
                  </span>
                  <span class="ed-chip font-mono-num !text-[10px]">
                    Gen {{ selectedLineage.generation }}
                  </span>
                  <span
                    v-if="selectedLineage.tonDnaId != null"
                    class="ed-chip ed-chip-gold font-mono-num !text-[10px]"
                  >
                    ✦ TON #{{ selectedLineage.tonDnaId }}
                  </span>
                </div>
                <p class="mt-0.5 text-[11.5px] truncate" style="color: var(--ed-text-muted)">
                  {{ selectedAncestryLabel }}
                  <span v-if="selectedPreview.fitnessPct != null"> · Fit {{ selectedPreview.fitnessPct }}%</span>
                </p>
              </div>
            </div>

            <div class="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
              <button
                type="button"
                class="ed-btn ed-btn-lapis ed-btn-sm !min-h-[38px] sm:flex-1"
                @click="store.openLineageInLab(selectedLineage.nodeId, 18, { mode: 'ontogenesis' })"
              >
                Open in Lab
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-terracotta ed-btn-sm !min-h-[38px] sm:flex-1"
                @click="store.beginPlantingLineageInGarden(selectedLineage.nodeId)"
              >
                Plant
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-sm !min-h-[38px]"
                @click="copyLineageSeed(selectedLineage.nodeId)"
              >
                {{ copiedSeedId === selectedLineage.nodeId ? 'Copied ✓' : 'Copy Seed' }}
              </button>
              <button
                type="button"
                class="ed-btn ed-btn-gold ed-btn-sm !min-h-[38px]"
                :disabled="store.mintBusyNodeId === selectedLineage.nodeId"
                @click="requestMint(selectedLineage.nodeId)"
              >
                {{
                  store.mintBusyNodeId === selectedLineage.nodeId
                    ? 'Minting…'
                    : selectedLineage.tonDnaId != null
                      ? `Minted #${selectedLineage.tonDnaId}`
                      : 'Mint'
                }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================
           TAB 3: GOALS (5 CJM SANCTUARY MILESTONES)
           ================================================================ -->
      <div v-else-if="tab === 'goals'" class="space-y-3">
        <!-- Sanctuary Progression Overview Bar -->
        <div class="ed-card p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-xs font-extrabold flex items-center gap-2">
                <span>Sanctuary Progression</span>
                <span class="ed-chip ed-chip-gold font-mono-num">
                  LVL {{ String(store.sanctuaryLevel).padStart(2, '0') }}
                </span>
              </div>
              <p class="mt-0.5 text-[11.5px]" style="color: var(--ed-text-muted)">
                Complete milestones to earn Pollen &amp; Stone and unlock new architecture.
              </p>
            </div>
            <span class="ed-pill-lapis px-2.5 py-0.5 text-xs font-mono-num">
              {{ store.cjmState.completedCount }}/{{ store.cjmState.totalChapters }} Done
            </span>
          </div>

          <div
            class="h-2.5 w-full rounded-full overflow-hidden"
            style="background: var(--ed-card-muted); border: 1px solid var(--ed-border)"
            role="progressbar"
            :aria-valuenow="store.cjmState.completedCount"
            :aria-valuemin="0"
            :aria-valuemax="store.cjmState.totalChapters"
          >
            <div
              class="h-full rounded-full transition-all duration-300"
              :style="{
                width: `${milestoneProgressPct}%`,
                background: 'linear-gradient(90deg, var(--ed-emerald) 0%, var(--ed-gold) 100%)',
              }"
            />
          </div>
        </div>

        <!-- 5 Chapter Cards -->
        <div class="space-y-2.5">
          <div
            v-for="ch in store.cjmState.chapters"
            :key="ch.id"
            class="ed-card p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
            :style="chapterCardStyle(ch)"
          >
            <div class="flex items-start gap-2.5 min-w-0 flex-1">
              <!-- Step Circle Indicator -->
              <span
                class="mt-0.5 h-7 w-7 rounded-full shrink-0 flex items-center justify-center text-xs font-extrabold font-mono-num"
                :style="chapterStepStyle(ch)"
                aria-hidden="true"
              >
                {{ ch.completed ? '✓' : ch.step }}
              </span>

              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-display text-base leading-tight">{{ ch.title }}</span>
                  <span
                    class="ed-chip !text-[10px]"
                    :class="ch.completed
                      ? 'ed-chip-active'
                      : isActiveChapter(ch)
                        ? 'ed-chip-gold'
                        : ''"
                  >
                    {{ ch.completed ? 'Completed' : isActiveChapter(ch) ? 'Active' : 'Upcoming' }}
                  </span>
                </div>

                <p class="text-xs" style="color: var(--ed-text-muted)">
                  {{ ch.subtitle }}
                  <strong
                    v-if="!ch.completed && ch.statusHint"
                    class="ml-1"
                    style="color: var(--ed-text)"
                  >
                    ({{ ch.statusHint }})
                  </strong>
                </p>

                <!-- Reward Chips -->
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="ed-chip ed-chip-gold font-mono-num !text-[10.5px]">
                    +{{ ch.reward.stone }} ◆ Stone
                  </span>
                  <span class="ed-chip ed-chip-active font-mono-num !text-[10.5px]">
                    +{{ ch.reward.pollen }} ✿ Pollen
                  </span>
                </div>
              </div>
            </div>

            <!-- Unmistakable Task CTA -->
            <div class="flex items-center justify-end sm:shrink-0">
              <button
                v-if="!ch.completed"
                type="button"
                class="ed-btn w-full sm:w-auto"
                :class="isActiveChapter(ch) ? 'ed-btn-lapis' : ''"
                @click="store.followChapter(ch)"
              >
                {{ ch.ctaLabel || 'Go to task' }} →
              </button>
              <span
                v-else
                class="text-xs font-bold px-2 py-1"
                style="color: var(--ed-emerald)"
              >
                Rewarded ✓
              </span>
            </div>
          </div>
        </div>

        <!-- All Milestones Complete Banner -->
        <div
          v-if="!store.cjmState.activeChapter"
          class="ed-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          style="border-color: var(--ed-gold); background: var(--ed-gold-tint)"
        >
          <div class="text-xs font-semibold flex items-center gap-2">
            <span class="text-base" style="color: var(--ed-gold)" aria-hidden="true">✦</span>
            <span>All sanctuary milestones complete! Breed rare lineages, share seeds, or mint on TON.</span>
          </div>
          <button
            type="button"
            class="ed-btn ed-btn-gold ed-btn-sm shrink-0"
            @click="uiStore.setScreen('lab')"
          >
            Breed in Lab →
          </button>
        </div>
      </div>

      <!-- ================================================================
           TAB 4: ACCOUNT, TON WALLET & REFERRAL SHARING
           ================================================================ -->
      <div v-else-if="tab === 'account'" class="space-y-3.5">
        <!-- Card 1: TON Wallet & DNA Store v5 -->
        <div class="ed-card p-3.5 sm:p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-gold)">
              TON Wallet &amp; DNA Store v5
            </div>
            <span
              class="ed-chip"
              :class="store.tonProofStatus === 'ready' ? 'ed-chip-active' : ''"
            >
              {{
                store.tonProofStatus === 'ready'
                  ? '● Verified'
                  : store.tonProofStatus === 'verifying'
                    ? 'Verifying…'
                    : 'Not connected'
              }}
            </span>
          </div>

          <p class="text-xs" style="color: var(--ed-text-muted)">
            Minting permanently inscribes a specimen's genome, chemistry, and portrait on the TON blockchain so you own and trade it on-chain.
          </p>

          <div class="ed-card-muted p-3 flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0 space-y-1">
              <div class="text-xs font-bold">
                {{ store.tonProofStatus === 'ready' ? 'Wallet verified for minting' : 'Connect a TON wallet to mint' }}
              </div>
              <div
                v-if="shortWalletAddress"
                class="text-[11px] font-mono-num"
                style="color: var(--ed-text-muted)"
              >
                Address: {{ shortWalletAddress }}
              </div>
              <div class="text-[11px] font-mono-num" style="color: var(--ed-text-muted)">
                {{ mintedCount }} {{ mintedCount === 1 ? 'specimen' : 'specimens' }} inscribed on TON
              </div>
              <div v-if="store.tonProofError" class="text-[11px] font-semibold" style="color: var(--ed-danger)">
                {{ store.tonProofError }}
              </div>
            </div>
            <TonConnectButton button-root-id="edenica-ton-connect" />
          </div>
        </div>

        <!-- Card 2: Referral / Share Sanctuary -->
        <div class="ed-card p-3.5 sm:p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-[11px] font-extrabold uppercase tracking-wider" style="color: var(--ed-lapis)">
              Share Sanctuary &amp; Invite Friends
            </div>
            <span class="ed-chip ed-chip-gold font-mono-num">
              {{ store.profile?.invitedCount || 0 }} joined
            </span>
          </div>

          <p class="text-xs" style="color: var(--ed-text-muted)">
            Earn <strong style="color: var(--ed-gold)">+50 ◆ Stone</strong> for each friend who enters Edenica with your link — they begin with <strong style="color: var(--ed-text)">+25 ◆ Stone</strong>.
          </p>

          <!-- Copyable Invite Link Box -->
          <div v-if="store.inviteLink" class="flex items-center gap-2">
            <input
              :value="store.inviteLink"
              type="text"
              readonly
              aria-label="Personal invite link"
              class="ed-input font-mono-num text-xs select-all"
              @focus="$event.target?.select?.()"
            />
            <button
              type="button"
              class="ed-btn shrink-0"
              @click="copyInviteLink"
            >
              {{ inviteCopied ? 'Copied ✓' : 'Copy' }}
            </button>
          </div>

          <button
            type="button"
            class="ed-btn ed-btn-lapis w-full"
            :disabled="!store.inviteLink"
            @click="store.shareInviteLink()"
          >
            Share Invite Link
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, markRaw, onBeforeUnmount, ref } from 'vue';
import { TonConnectButton, useTonConnectUI } from '../../tonconnect';
import { Flower } from '../../flower/flower.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import SpecimenMiniPreview from '../hud/SpecimenMiniPreview.vue';

// Module-level cache of lightweight grown preview specimens so switching tabs stays instant.
const previewCache = new Map();
const MAX_PREVIEW_CACHE = 64;

function getOrBuildCachedPreview(item, fallbackContext) {
  const key = `${item.nodeId}:${item.genotypeHex}`;
  if (previewCache.has(key)) return previewCache.get(key);
  try {
    const flw = new Flower({
      name: item.name,
      genotype: item.genotypeHex,
      context: item.context || fallbackContext,
      generation: item.generation,
      parentIds: item.parentNodeIds || [],
      ledgeRadius: 0.5,
    });
    flw.grow(14, { terraceLight: 0.9, terraceMoisture: 0.88, physicsStepsPerGrow: 4 });
    const summary = flw.getTelemetrySummary();
    const entry = {
      flower: markRaw(flw),
      fitnessPct: Math.round((summary?.fitness?.score || 0) * 100),
      formLabel: summary?.formLabel || '',
    };
    if (previewCache.size >= MAX_PREVIEW_CACHE) {
      const oldestKey = previewCache.keys().next().value;
      if (oldestKey !== undefined) previewCache.delete(oldestKey);
    }
    previewCache.set(key, entry);
    return entry;
  } catch {
    return { flower: null, fitnessPct: null, formLabel: '' };
  }
}

const emit = defineEmits(['mint-lineage']);

const store = useStore();
const uiStore = useUiStore();
const { tonConnectUI } = useTonConnectUI();

const tab = ref('specimens');
const importOpen = ref(false);
const selectedNodeId = ref(store.labActiveNodeId || store.lineages[0]?.nodeId || null);
const seedInput = ref('');
const confirmDeleteId = ref(null);
const copiedSeedId = ref(null);
const inviteCopied = ref(false);

let deleteTimer = null;
let copySeedTimer = null;
let copyInviteTimer = null;

onBeforeUnmount(() => {
  clearTimeout(deleteTimer);
  clearTimeout(copySeedTimer);
  clearTimeout(copyInviteTimer);
});

const highestGeneration = computed(() => {
  let maxG = 0;
  for (const item of store.lineages) {
    const g = Number(item.generation) || 0;
    if (g > maxG) maxG = g;
  }
  return maxG;
});

const mintedCount = computed(() =>
  store.lineages.filter((item) => item.tonDnaId != null).length,
);

const tabs = computed(() => [
  {
    id: 'specimens',
    label: 'Specimens',
    badge: String(store.lineages.length),
    icon: 'M12 21V12Q12 4 3 4Q3 13 12 13M12 17Q12 8 21 8Q21 17 12 17',
    dot: null,
  },
  {
    id: 'tree',
    label: 'Tree',
    badge: null,
    icon: 'M9 3H15V9H9ZM12 9V12M5 15V12H19V15M2 15H8V21H2ZM16 15H22V21H16Z',
    dot: null,
  },
  {
    id: 'goals',
    label: 'Goals',
    badge: `${store.cjmState.completedCount}/${store.cjmState.totalChapters}`,
    icon: 'M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z',
    dot: store.cjmState.activeChapter ? 'var(--ed-emerald)' : null,
  },
  {
    id: 'account',
    label: 'Account',
    badge: null,
    icon: 'M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M19 12h2M15 9h5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-5a3 3 0 0 1 0-6z',
    dot: store.tonProofStatus === 'ready' ? 'var(--ed-emerald)' : null,
  },
]);

const nameByNodeId = computed(() => {
  const map = new Map();
  for (const item of store.lineages) {
    map.set(item.nodeId, item.name);
  }
  return map;
});

// Map of live planted specimens keyed by lineage nodeId (reused for zero-cost previews & status badges)
const plantedFlowerByNodeId = computed(() => {
  void store.simRevision;
  const map = new Map();
  const eco = store.ecosystemRef;
  if (eco?.specimensByTile) {
    for (const slot of eco.specimensByTile.values()) {
      if (slot?.nodeId && slot?.flower && !map.has(slot.nodeId)) {
        map.set(slot.nodeId, slot.flower);
      }
    }
  }
  return map;
});

function resolvePreview(item) {
  if (!item) return { flower: null, fitnessPct: null, formLabel: '' };
  const livePlanted = plantedFlowerByNodeId.value.get(item.nodeId);
  if (livePlanted && livePlanted.age >= 4) {
    const summary = livePlanted.getTelemetrySummary();
    return {
      flower: livePlanted,
      fitnessPct: Math.round((summary?.fitness?.score || 0) * 100),
      formLabel: summary?.formLabel || '',
    };
  }
  if (store.labActiveNodeId === item.nodeId && store.labFlowerRef && store.labFlowerRef.age >= 4) {
    const summary = store.labFlowerRef.getTelemetrySummary();
    return {
      flower: store.labFlowerRef,
      fitnessPct: Math.round((summary?.fitness?.score || 0) * 100),
      formLabel: summary?.formLabel || '',
    };
  }
  return getOrBuildCachedPreview(item, store.activeShrineContext);
}

function formatOriginLabel(item) {
  const count = item.parentNodeIds?.length || 0;
  if (count === 0) return 'Founder';
  if (count === 1) return 'Self-bred';
  return 'Hybrid';
}

function formatParentNames(item) {
  if (!Array.isArray(item.parentNodeIds) || !item.parentNodeIds.length) return '';
  const resolved = item.parentNodeIds
    .map((pid) => nameByNodeId.value.get(pid))
    .filter(Boolean);
  if (resolved.length) return resolved.join(' × ');
  return item.parentNodeIds.length === 1 ? '1 parent' : `${item.parentNodeIds.length} parents`;
}

const specimenCards = computed(() =>
  store.lineages.map((item) => {
    const preview = resolvePreview(item);
    return {
      ...item,
      preview,
      fitnessPct: preview.fitnessPct,
      formLabel: preview.formLabel,
      originLabel: formatOriginLabel(item),
      parentNames: formatParentNames(item),
      isPlanted: plantedFlowerByNodeId.value.has(item.nodeId),
      isInLab: store.labActiveNodeId === item.nodeId,
    };
  }),
);

const selectedLineage = computed(() =>
  store.lineages.find((item) => item.nodeId === selectedNodeId.value) || store.lineages[0] || null,
);

const activeTreeNodeId = computed(() => selectedLineage.value?.nodeId || null);

const selectedPreview = computed(() => resolvePreview(selectedLineage.value));

const selectedAncestryLabel = computed(() => {
  const item = selectedLineage.value;
  if (!item) return '';
  const parents = formatParentNames(item);
  return parents ? `Parents: ${parents}` : 'Founder lineage';
});

const treeGraph = computed(() => {
  const items = store.lineages;
  if (!items.length) return { width: 460, height: 180, columns: [], nodes: [], edges: [] };

  const byGen = new Map();
  let maxGen = 0;
  for (const item of items) {
    const g = Math.max(0, Number(item.generation) || 0);
    if (g > maxGen) maxGen = g;
    if (!byGen.has(g)) byGen.set(g, []);
    byGen.get(g).push(item);
  }

  const colSpacing = 128;
  const rowSpacing = 62;
  const topBand = 34;
  const bottomPad = 24;
  let maxRows = 1;
  for (const list of byGen.values()) {
    if (list.length > maxRows) maxRows = list.length;
  }

  const width = Math.max(300, (maxGen + 1) * colSpacing + 32);
  const height = Math.max(176, topBand + maxRows * rowSpacing + bottomPad);
  const startX = (width - maxGen * colSpacing) / 2;

  const columns = [];
  for (let g = 0; g <= maxGen; g++) {
    columns.push({ gen: g, x: startX + g * colSpacing });
  }

  const nodes = [];
  const posById = new Map();

  for (const [gen, list] of [...byGen.entries()].sort((a, b) => a[0] - b[0])) {
    const x = startX + gen * colSpacing;
    const usableHeight = height - topBand - bottomPad;
    list.forEach((item, idx) => {
      const y = topBand + (usableHeight / (list.length + 1)) * (idx + 1);
      const node = {
        nodeId: item.nodeId,
        name: item.name,
        generation: gen,
        tonDnaId: item.tonDnaId ?? null,
        shortName: item.name.length > 14 ? `${item.name.slice(0, 13)}…` : item.name,
        x,
        y,
      };
      nodes.push(node);
      posById.set(item.nodeId, node);
    });
  }

  const focusedId = activeTreeNodeId.value;
  const edges = [];
  for (const item of items) {
    const child = posById.get(item.nodeId);
    if (!child || !Array.isArray(item.parentNodeIds)) continue;
    for (const pid of item.parentNodeIds) {
      const parent = posById.get(pid);
      if (!parent) continue;
      const mx = (parent.x + child.x) * 0.5;
      edges.push({
        d: `M ${parent.x + 12} ${parent.y} C ${mx} ${parent.y}, ${mx} ${child.y}, ${child.x - 12} ${child.y}`,
        highlighted: focusedId === item.nodeId || focusedId === pid,
      });
    }
  }

  return { width, height, columns, nodes, edges };
});

const milestoneProgressPct = computed(() => {
  const total = Math.max(1, store.cjmState.totalChapters || 1);
  return Math.round((store.cjmState.completedCount / total) * 100);
});

function isActiveChapter(ch) {
  return store.cjmState.activeChapter?.id === ch.id;
}

function chapterCardStyle(ch) {
  if (isActiveChapter(ch)) {
    return {
      borderColor: 'var(--ed-emerald)',
      background: 'color-mix(in srgb, var(--ed-card) 92%, var(--ed-emerald-tint))',
    };
  }
  if (ch.completed) {
    return { opacity: 0.88 };
  }
  return {};
}

function chapterStepStyle(ch) {
  if (ch.completed) {
    return {
      background: 'var(--ed-emerald)',
      color: 'var(--ed-card-solid)',
    };
  }
  if (isActiveChapter(ch)) {
    return {
      background: 'var(--ed-emerald-tint)',
      color: 'var(--ed-emerald)',
      border: '1.5px solid var(--ed-emerald)',
    };
  }
  return {
    background: 'var(--ed-card-muted)',
    color: 'var(--ed-text-muted)',
    border: '1px solid var(--ed-border)',
  };
}

const shortWalletAddress = computed(() => {
  const addr = String(store.profile?.walletAddress || '').trim();
  if (!addr) return '';
  if (addr.length <= 16) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-6)}`;
});

function openInTree(nodeId) {
  selectedNodeId.value = nodeId;
  tab.value = 'tree';
}

function onDeleteLineage(nodeId) {
  if (confirmDeleteId.value !== nodeId) {
    confirmDeleteId.value = nodeId;
    clearTimeout(deleteTimer);
    deleteTimer = setTimeout(() => {
      confirmDeleteId.value = null;
    }, 3500);
    return;
  }
  confirmDeleteId.value = null;
  store.deleteLineage(nodeId);
  if (selectedNodeId.value === nodeId) {
    selectedNodeId.value = store.lineages[0]?.nodeId || null;
  }
}

async function copyInviteLink() {
  const url = store.inviteLink;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    inviteCopied.value = true;
    clearTimeout(copyInviteTimer);
    copyInviteTimer = setTimeout(() => {
      inviteCopied.value = false;
    }, 2000);
    uiStore.addToast({
      type: 'success',
      title: 'Invite Link Copied',
      message: 'Share it to earn +50 Stone per friend.',
    });
  } catch {
    uiStore.addToast({
      type: 'info',
      title: 'Invite Link',
      message: url,
    });
  }
}

async function copyLineageSeed(nodeId) {
  const code = store.exportSeedCode(nodeId);
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    copiedSeedId.value = nodeId;
    clearTimeout(copySeedTimer);
    copySeedTimer = setTimeout(() => {
      copiedSeedId.value = null;
    }, 2000);
    uiStore.addToast({
      type: 'success',
      title: 'EDENICA1 Seed Copied',
      message: 'Share this seed code or paste it into any Edenica sanctuary.',
    });
  } catch {
    importOpen.value = true;
    seedInput.value = code;
    uiStore.addToast({
      type: 'info',
      title: 'Seed Placed in Input Box',
      message: 'Copy the EDENICA1 seed code from the import box.',
    });
  }
}

function onImportSeed() {
  if (!seedInput.value.trim()) return;
  try {
    const newId = store.importSeedCode(seedInput.value);
    seedInput.value = '';
    importOpen.value = false;
    if (newId) selectedNodeId.value = newId;
  } catch (err) {
    uiStore.addToast({
      type: 'error',
      title: 'Invalid Seed Code',
      message: err instanceof Error ? err.message : 'Could not decode EDENICA1 seed.',
    });
  }
}

function requestMint(nodeId) {
  emit('mint-lineage', { nodeId, tonConnectUI });
}
</script>

<style scoped>
.ed-tree-canvas {
  background: var(--ed-canvas-bg, var(--ed-card-muted));
  border: 1px solid var(--ed-border);
}

.ed-tree-node:focus-visible {
  outline: none;
}

.ed-tree-node:focus-visible circle:nth-of-type(2) {
  stroke: var(--ed-gold);
  stroke-width: 2;
}

.ed-tree-text-default {
  fill: var(--ed-text);
}

.ed-tree-text-selected {
  fill: #ffffff;
}

.ed-tree-text-gold {
  fill: #241b0e;
}

:global([data-theme='dark']) .ed-tree-text-selected {
  fill: #06180d;
}
</style>
