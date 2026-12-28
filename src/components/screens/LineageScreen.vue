<template>
  <section
    class="fixed inset-x-0 top-[48px] bottom-[calc(56px+var(--ed-safe-bottom))] z-20 overflow-y-auto ed-scroll-y"
    style="background: var(--ed-bg)"
  >
    <div class="mx-auto w-full max-w-3xl p-2.5 sm:p-6 space-y-3.5 sm:space-y-4 pb-20 sm:pb-10">
      <!-- Codex Header & Sanctuary Rank Summary -->
      <header class="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div class="min-w-0">
          <h1 class="ed-title">Codex</h1>
          <div class="text-xs mt-0.5" style="color: var(--ed-text-muted)">
            LV {{ store.sanctuaryLevel }} · {{ store.cjmState.currentRank?.title }}
            <template v-if="store.cjmState.nextRank">
              · Next: LV {{ store.cjmState.nextRank.level }} ({{ store.cjmState.nextRank.unlock }})
            </template>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5 shrink-0">
          <span class="ed-chip ed-chip-gold font-mono-num">
            {{ store.cjmState.completedCommissions }} commissions
          </span>
          <span class="ed-chip ed-chip-active font-mono-num">
            {{ store.cjmState.atlas.discoveredCount }} molecules
          </span>
          <span class="ed-chip font-mono-num">
            {{ store.lineages.length }} lineages
          </span>
        </div>
      </header>

      <!-- 3-Tab Segmented Navigation -->
      <div class="ed-tab-strip grid-cols-3" role="tablist" aria-label="Codex sections">
        <button
          v-for="item in tabs"
          :key="item.id"
          type="button"
          role="tab"
          class="ed-tab-pill flex-col sm:flex-row gap-0.5 sm:gap-1.5 !py-1.5 !px-1 sm:!px-3 min-w-0 min-h-[44px] sm:min-h-[38px]"
          :aria-pressed="tab === item.id"
          :aria-selected="tab === item.id"
          @click="selectTab(item.id)"
        >
          <span class="text-[11px] sm:text-xs font-bold leading-tight truncate max-w-full">{{ item.label }}</span>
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
            class="absolute top-1.5 right-1.5 h-2 w-2 rounded-full"
            :style="{ background: item.dot }"
            aria-hidden="true"
          />
        </button>
      </div>

      <!-- ================================================================
           TAB 1: ROYAL COMMISSIONS, EMERGENT ATLAS & RANK TRACK
           ================================================================ -->
      <div v-if="tab === 'commissions'" class="space-y-3.5">
        <!-- Layer 2: 3 Rotating Non-Destructive Royal Commissions -->
        <div class="ed-card p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="ed-kicker">Rotating Royal Commissions</div>
              <p class="text-xs mt-0.5" style="color: var(--ed-text-muted)">
                Verified non-destructively on Sanctuary organisms (plants stay in your Garden).
              </p>
            </div>
            <button
              type="button"
              class="ed-btn ed-btn-sm !min-h-[32px]"
              :disabled="!store.canRerollCommissions"
              :title="store.canRerollCommissions ? 'Refresh all 3 Royal Commissions (1 free reroll per season)' : 'Advance 1 season for your next free reroll'"
              @click="store.rerollRoyalCommissions()"
            >
              ↻ Reroll {{ store.canRerollCommissions ? '(1/season)' : '(Used)' }}
            </button>
          </div>

          <div class="space-y-2">
            <article
              v-for="comm in store.cjmState.commissions"
              :key="comm.id"
              class="ed-card-muted p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              :style="comm.claimable ? { borderColor: 'var(--ed-gold)' } : {}"
            >
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <strong class="font-display text-base leading-tight">{{ comm.title }}</strong>
                  <span
                    class="ed-chip font-mono-num !text-[10px]"
                    :class="comm.claimable ? 'ed-chip-gold' : ''"
                  >
                    {{ comm.progressLabel }}
                  </span>
                </div>
                <p class="text-xs" style="color: var(--ed-text-muted)">{{ comm.subtitle }}</p>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="ed-chip ed-chip-gold font-mono-num !text-[10.5px]">+{{ comm.reward.stone }} ◆ Stone</span>
                  <span class="ed-chip ed-chip-active font-mono-num !text-[10.5px]">+{{ comm.reward.pollen }} ✿ Pollen</span>
                </div>
              </div>

              <div class="flex items-center justify-end sm:shrink-0">
                <button
                  v-if="comm.claimable"
                  type="button"
                  class="ed-btn ed-btn-gold w-full sm:w-auto !min-h-[36px]"
                  @click="store.claimRoyalCommission(comm.id)"
                >
                  Claim Reward ✦
                </button>
                <button
                  v-else
                  type="button"
                  class="ed-btn w-full sm:w-auto !min-h-[36px]"
                  @click="store.followChapter(comm)"
                >
                  {{ comm.ctaLabel }} →
                </button>
              </div>
            </article>
          </div>
        </div>

        <!-- Layer 1: Act I Onboarding Milestones -->
        <div class="ed-card p-3.5 space-y-2.5">
          <button
            type="button"
            class="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            @click="actOneOpen = !actOneOpen"
          >
            <div>
              <div class="ed-kicker">Act I · Sanctuary Foundations</div>
              <div class="text-xs font-bold mt-0.5">
                {{ store.cjmState.completedCount }} / {{ store.cjmState.totalChapters }} Completed
              </div>
            </div>
            <span class="text-xs font-bold" style="color: var(--ed-lapis)">
              {{ actOneOpen ? 'Hide ▴' : 'Show ▾' }}
            </span>
          </button>

          <div v-if="actOneOpen" class="space-y-2 pt-2 border-t" style="border-color: var(--ed-border)">
            <div
              v-for="ch in store.cjmState.chapters"
              :key="ch.id"
              class="ed-card-muted p-2.5 flex items-center justify-between gap-2"
            >
              <div class="flex items-center gap-2 min-w-0">
                <span
                  class="h-6 w-6 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold font-mono-num"
                  :style="ch.completed
                    ? { background: 'var(--ed-emerald)', color: '#fff' }
                    : { background: 'var(--ed-card)', color: 'var(--ed-text-muted)', border: '1px solid var(--ed-border)' }"
                >
                  {{ ch.completed ? '✓' : ch.step }}
                </span>
                <div class="min-w-0">
                  <div class="text-xs font-bold truncate">{{ ch.title }}</div>
                  <div class="text-[11px] truncate" style="color: var(--ed-text-muted)">
                    {{ ch.subtitle }} · +{{ ch.reward.stone }}◆ +{{ ch.reward.pollen }}✿
                  </div>
                </div>
              </div>
              <button
                v-if="!ch.completed"
                type="button"
                class="ed-btn ed-btn-sm shrink-0"
                @click="store.followChapter(ch)"
              >
                {{ ch.ctaLabel }} →
              </button>
              <span v-else class="text-[11px] font-bold shrink-0" style="color: var(--ed-emerald)">Done</span>
            </div>
          </div>
        </div>

        <!-- Layer 3A: 6 Sanctuary Personal Records -->
        <div class="ed-card p-3.5 space-y-2.5">
          <div class="ed-kicker">Sanctuary Personal Records</div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div v-for="rec in recordCards" :key="rec.id" class="ed-card-muted p-2.5 space-y-0.5">
              <div class="text-[10.5px] font-semibold" style="color: var(--ed-text-muted)">{{ rec.label }}</div>
              <div class="text-sm font-extrabold font-mono-num">{{ rec.display }}</div>
              <div class="text-[10px] truncate" style="color: var(--ed-text-muted)">
                {{ rec.holder ? `${rec.holder} (S${rec.season})` : 'Unclaimed' }}
              </div>
            </div>
          </div>
        </div>

        <!-- Layer 3B: Emergent Molecular Atlas -->
        <div class="ed-card p-3.5 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="ed-kicker">Emergent Molecular Atlas (+12◆ First Discovery)</div>
              <p class="text-xs mt-0.5" style="color: var(--ed-text-muted)">
                Unique de novo molecular graphs synthesized inside living Sanctuary cells.
              </p>
            </div>
            <span class="ed-chip ed-chip-active font-mono-num">
              {{ store.cjmState.atlas.discoveredCount }}
            </span>
          </div>

          <div
            v-if="!store.cjmState.atlas.discoveredMolecules.length"
            class="ed-card-muted p-4 text-center text-xs"
            style="color: var(--ed-text-muted)"
          >
            Grow, crossbreed, and react Shrine solutes to synthesize your first de novo intracellular molecules.
          </div>

          <div v-else class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div
              v-for="mol in store.cjmState.atlas.discoveredMolecules"
              :key="mol.key"
              class="ed-card-muted p-2 flex items-center gap-2 min-w-0"
            >
              <span
                class="h-4 w-4 rounded-full shrink-0 border border-black/15"
                :style="{ background: rgbCss(mol.rgb) }"
              />
              <div class="min-w-0 flex-1">
                <div class="text-xs font-extrabold font-mono-num truncate">{{ mol.formula || 'Cluster' }}</div>
                <div class="text-[10px] truncate" style="color: var(--ed-text-muted)">
                  Season {{ mol.season }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Sanctuary Rank Track (Lv 1..12) -->
        <div class="ed-card p-3.5 space-y-2">
          <div class="ed-kicker">Sanctuary Rank Unlocks (LV 1–12)</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <div
              v-for="r in store.cjmState.rankTrack"
              :key="r.level"
              class="ed-card-muted px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
              :style="r.level <= store.sanctuaryLevel ? { borderColor: 'var(--ed-emerald)' } : { opacity: 0.65 }"
            >
              <div class="min-w-0">
                <span class="font-mono-num font-bold mr-1.5" :style="{ color: r.level <= store.sanctuaryLevel ? 'var(--ed-emerald)' : 'var(--ed-gold)' }">
                  LV {{ r.level }}
                </span>
                <span class="font-semibold">{{ r.unlock }}</span>
              </div>
              <span v-if="r.level <= store.sanctuaryLevel" class="text-[10px] font-bold shrink-0" style="color: var(--ed-emerald)">✓</span>
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================
           TAB 2: SPECIMENS COLLECTION & PHYLOGENETIC ANCESTRY TREE
           ================================================================ -->
      <div v-else-if="tab === 'specimens'" class="space-y-3">
        <!-- View Switcher: Collection Cards vs Ancestry DAG -->
        <div class="flex items-center justify-between gap-2">
          <div class="ed-card-muted p-0.5 inline-grid grid-cols-2 gap-0.5">
            <button
              type="button"
              class="rounded-md px-3 py-1 text-xs font-bold cursor-pointer"
              :class="specimenSubView === 'list' ? 'ed-pill-lapis' : ''"
              @click="specimenSubView = 'list'"
            >
              Specimens ({{ store.lineages.length }})
            </button>
            <button
              type="button"
              class="rounded-md px-3 py-1 text-xs font-bold cursor-pointer"
              :class="specimenSubView === 'tree' ? 'ed-pill-lapis' : ''"
              @click="specimenSubView = 'tree'"
            >
              Ancestry Tree
            </button>
          </div>

          <button
            type="button"
            class="ed-btn ed-btn-sm"
            @click="tab = 'market'"
          >
            + Import / Market
          </button>
        </div>

        <!-- Subview A: Specimen Cards -->
        <template v-if="specimenSubView === 'list'">
          <div v-if="!store.lineages.length" class="ed-card p-6 text-center space-y-3">
            <div class="font-display text-lg">No lineages archived yet</div>
            <div class="flex flex-wrap items-center justify-center gap-2">
              <button type="button" class="ed-btn ed-btn-lapis" @click="uiStore.setScreen('lab')">Open Lab</button>
              <button type="button" class="ed-btn" @click="uiStore.setScreen('garden')">Go to Garden</button>
            </div>
          </div>

          <div v-else class="space-y-3">
            <article
              v-for="item in specimenCards"
              :key="item.nodeId"
              class="ed-card ed-interactive-card p-3 sm:p-3.5 space-y-3"
            >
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
                    <h2 class="font-display text-lg leading-tight truncate">{{ item.name }}</h2>
                    <span class="ed-chip font-mono-num shrink-0">Gen {{ item.generation }}</span>
                  </div>

                  <div class="flex flex-wrap items-center gap-1.5">
                    <span
                      class="ed-chip"
                      :class="item.guestStock ? '' : 'ed-chip-active'"
                      :title="item.guestStock ? 'Imported Guest Stock — cross-breed in Lab to create Sanctuary offspring' : 'Sanctuary Stock — eligible for Royal Commissions & Atlas records'"
                    >
                      {{ item.guestStock ? 'Guest Stock' : '✦ Sanctuary' }}
                    </span>
                    <span class="ed-chip">{{ item.ancestryBadge }}</span>
                    <span v-if="item.isPlanted" class="ed-chip ed-chip-active">● Planted</span>
                    <span v-if="item.isInLab" class="ed-chip ed-chip-water">In Lab</span>
                    <span v-if="item.tonDnaId != null" class="ed-chip ed-chip-gold font-mono-num">
                      ✦ TON #{{ item.tonDnaId }}
                    </span>
                  </div>

                  <p class="text-[11.5px] truncate" style="color: var(--ed-text-muted)">
                    <span v-if="item.parentNames">From {{ item.parentNames }}</span>
                    <span v-else>{{ item.guestStock ? 'External seed — cross in Lab to naturalize.' : 'Founder lineage.' }}</span>
                  </p>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-1.5 sm:gap-2">
                <button
                  type="button"
                  class="ed-btn ed-btn-lapis !min-h-[38px] !px-2.5 w-full"
                  @click="store.openLineageInLab(item.nodeId, 18, { mode: 'breed' })"
                >
                  Breed in Lab
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-terracotta !min-h-[38px] !px-2.5 w-full"
                  @click="store.beginPlantingLineageInGarden(item.nodeId)"
                >
                  Plant in Garden
                </button>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t" style="border-color: var(--ed-border)">
                <button type="button" class="ed-btn ed-btn-sm !min-h-[32px]" @click="copyLineageSeed(item.nodeId)">
                  {{ copiedSeedId === item.nodeId ? 'Copied ✓' : 'Copy Seed' }}
                </button>
                <button type="button" class="ed-btn ed-btn-sm !min-h-[32px]" @click="store.shareSeedCode(item.nodeId)">
                  Share
                </button>
                <button type="button" class="ed-btn ed-btn-sm !min-h-[32px]" @click="openInTree(item.nodeId)">
                  Tree
                </button>
                <button
                  type="button"
                  class="ed-btn ed-btn-gold ed-btn-sm !min-h-[32px]"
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
                  class="ed-btn ed-btn-danger ed-btn-sm !min-h-[32px] ml-auto"
                  @click="onDeleteLineage(item.nodeId)"
                >
                  {{ confirmDeleteId === item.nodeId ? 'Confirm?' : 'Remove' }}
                </button>
              </div>
            </article>
          </div>
        </template>

        <!-- Subview B: Phylogenetic Ancestry DAG -->
        <div v-else class="ed-card p-3 sm:p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="ed-kicker">Phylogenetic Ancestry DAG</div>
            <div class="flex items-center gap-2 text-[10.5px]" style="color: var(--ed-text-muted)">
              <span>● Sanctuary / Guest</span>
              <span style="color: var(--ed-gold)">● TON Inscribed</span>
            </div>
          </div>

          <div
            v-if="!treeGraph.nodes.length"
            class="rounded-xl p-6 text-center text-xs"
            style="background: var(--ed-card-muted); color: var(--ed-text-muted)"
          >
            Breed or save specimens to populate your ancestry graph.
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
              aria-label="Phylogenetic ancestry graph"
            >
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
                <text :x="col.x" y="15" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--ed-text-muted)">
                  Gen {{ col.gen }}
                </text>
              </g>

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

              <g
                v-for="node in treeGraph.nodes"
                :key="node.nodeId"
                class="cursor-pointer"
                role="button"
                tabindex="0"
                @click="selectedNodeId = node.nodeId"
              >
                <circle
                  v-if="activeTreeNodeId === node.nodeId"
                  :cx="node.x"
                  :cy="node.y"
                  r="18"
                  fill="var(--ed-emerald-tint)"
                  stroke="var(--ed-emerald)"
                  stroke-width="1.4"
                />
                <circle :cx="node.x" :cy="node.y" r="19" fill="transparent" />
                <circle
                  :cx="node.x"
                  :cy="node.y"
                  :r="activeTreeNodeId === node.nodeId ? 13.5 : 11"
                  :fill="node.tonDnaId != null ? 'var(--ed-gold)' : activeTreeNodeId === node.nodeId ? 'var(--ed-emerald)' : 'var(--ed-card-solid)'"
                  :stroke="node.tonDnaId != null ? 'var(--ed-gold-deep)' : 'var(--ed-emerald)'"
                  stroke-width="2"
                />
                <text
                  :x="node.x"
                  :y="node.y + 3.5"
                  text-anchor="middle"
                  font-size="10"
                  font-weight="800"
                  :class="node.tonDnaId != null ? 'ed-tree-text-gold' : activeTreeNodeId === node.nodeId ? 'ed-tree-text-selected' : 'ed-tree-text-default'"
                >
                  G{{ node.generation }}
                </text>
                <text
                  :x="node.x"
                  :y="node.y + 26"
                  text-anchor="middle"
                  font-size="10"
                  font-weight="600"
                  :fill="activeTreeNodeId === node.nodeId ? 'var(--ed-text)' : 'var(--ed-text-muted)'"
                >
                  {{ node.shortName }}
                </text>
              </g>
            </svg>
          </div>

          <div v-if="selectedLineage" class="ed-card-muted p-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <SpecimenMiniPreview
                class="h-12 w-12 shrink-0"
                :flower="selectedPreview.flower"
                :pixel-width="104"
                :pixel-height="104"
                :auto-rotate="true"
              />
              <div class="min-w-0">
                <div class="text-sm font-bold truncate">{{ selectedLineage.name }} (G{{ selectedLineage.generation }})</div>
                <div class="text-[11px] truncate" style="color: var(--ed-text-muted)">
                  {{ selectedLineage.guestStock ? 'Guest Stock' : 'Sanctuary Stock' }} · {{ selectedAncestryLabel }}
                </div>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" class="ed-btn ed-btn-lapis ed-btn-sm" @click="store.openLineageInLab(selectedLineage.nodeId, 18, { mode: 'breed' })">
                Breed
              </button>
              <button type="button" class="ed-btn ed-btn-terracotta ed-btn-sm" @click="store.beginPlantingLineageInGarden(selectedLineage.nodeId)">
                Plant
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================
           TAB 3: EDENICA1 SEED EXCHANGE & TON DNA STORE V5 MARKET
           ================================================================ -->
      <div v-else-if="tab === 'market'" class="space-y-3.5">
        <!-- Portable EDENICA1 Seed Exchange -->
        <div class="ed-card p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="ed-kicker">Portable Seed Exchange (EDENICA1:)</div>
              <p class="text-xs mt-0.5" style="color: var(--ed-text-muted)">
                Imported seeds enter as <strong>Guest Stock</strong> — plant them or cross-breed in the Lab to birth true <strong>Sanctuary</strong> offspring!
              </p>
            </div>
            <button
              v-if="store.lineages.length"
              type="button"
              class="ed-btn ed-btn-sm"
              @click="copyLineageSeed(store.labActiveNodeId || store.lineages[0].nodeId)"
            >
              Export Active Seed
            </button>
          </div>

          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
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
              Import Guest Seed
            </button>
          </div>
        </div>

        <!-- TON DNA Store v5 On-Chain Gallery (GET /api/market) -->
        <div class="ed-card p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="ed-kicker">TON DNA Store v5 · On-Chain Gallery</div>
              <div class="text-xs mt-0.5" style="color: var(--ed-text-muted)">
                {{ store.marketStandalone
                  ? 'Standalone browser mode — connect via Telegram Mini App to browse live global chain inscriptions.'
                  : `${store.marketTotal} inscribed DNA composition${store.marketTotal === 1 ? '' : 's'}` }}
              </div>
            </div>

            <div class="flex items-center gap-1.5">
              <div v-if="!store.marketStandalone" class="ed-card-muted p-0.5 inline-grid grid-cols-2 gap-0.5">
                <button
                  type="button"
                  class="rounded px-2 py-0.5 text-[11px] font-bold cursor-pointer"
                  :class="!store.marketMineOnly ? 'ed-pill-lapis' : ''"
                  @click="store.fetchTonMarket({ mineOnly: false })"
                >
                  All
                </button>
                <button
                  type="button"
                  class="rounded px-2 py-0.5 text-[11px] font-bold cursor-pointer"
                  :class="store.marketMineOnly ? 'ed-pill-lapis' : ''"
                  @click="store.fetchTonMarket({ mineOnly: true })"
                >
                  My Wallet
                </button>
              </div>
              <button
                type="button"
                class="ed-btn ed-btn-sm"
                :disabled="store.marketLoading"
                @click="store.fetchTonMarket()"
              >
                {{ store.marketLoading ? 'Loading…' : '↻ Refresh' }}
              </button>
            </div>
          </div>

          <!-- Inline Wallet Connect Strip for Minting & My Wallet Filter -->
          <div class="ed-card-muted p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs">
              <strong>{{ store.tonProofStatus === 'ready' ? '● TON Wallet Verified' : 'Connect TON Wallet to Mint' }}</strong>
              <span v-if="shortWalletAddress" class="font-mono-num ml-1.5" style="color: var(--ed-text-muted)">
                ({{ shortWalletAddress }})
              </span>
            </div>
            <TonConnectButton button-root-id="edenica-codex-ton-connect" />
          </div>

          <div v-if="store.marketError" class="text-xs font-semibold" style="color: var(--ed-danger)">
            {{ store.marketError }}
          </div>

          <div
            v-if="!store.marketItems.length && !store.marketLoading"
            class="ed-card-muted p-5 text-center text-xs"
            style="color: var(--ed-text-muted)"
          >
            No inscribed TON DNA specimens found yet. Mint any saved lineage from your Specimens tab to inscribe it on TON DNA Store v5.
          </div>

          <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <article
              v-for="mItem in store.marketItems"
              :key="mItem.tonDnaId"
              class="ed-card-muted p-3 flex items-center gap-3 min-w-0"
            >
              <img
                v-if="mItem.thumbnailUrl"
                :src="mItem.thumbnailUrl"
                :alt="`TON DNA #${mItem.tonDnaId}`"
                class="h-16 w-16 rounded-xl object-cover shrink-0 border"
                style="border-color: var(--ed-border)"
              />
              <div
                v-else
                class="h-16 w-16 rounded-xl shrink-0 flex items-center justify-center font-mono-num text-xs font-bold border"
                style="background: var(--ed-card); border-color: var(--ed-border); color: var(--ed-gold)"
              >
                #{{ mItem.tonDnaId }}
              </div>

              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center justify-between gap-1.5">
                  <strong class="text-xs font-bold font-mono-num truncate">TON DNA #{{ mItem.tonDnaId }}</strong>
                  <span class="ed-chip font-mono-num !text-[10px]">G{{ mItem.generation }}</span>
                </div>
                <div class="text-[10.5px] font-mono-num truncate" style="color: var(--ed-text-muted)">
                  {{ shortAddr(mItem.ownerAddress) }}
                </div>
                <button
                  type="button"
                  class="ed-btn ed-btn-sm ed-btn-lapis !min-h-[28px] w-full"
                  @click="store.importMarketSpecimen(mItem)"
                >
                  Load in Lab (Guest)
                </button>
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, markRaw, onBeforeUnmount, onMounted, ref } from 'vue';
import { Flower } from '../../flower/flower.js';
import { useStore } from '../../store/index.js';
import { useUiStore } from '../../store/uiStore.js';
import { TonConnectButton, useTonConnectUI } from '../../tonconnect';
import SpecimenMiniPreview from '../hud/SpecimenMiniPreview.vue';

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
    const entry = { flower: markRaw(flw) };
    if (previewCache.size >= MAX_PREVIEW_CACHE) {
      const oldestKey = previewCache.keys().next().value;
      if (oldestKey !== undefined) previewCache.delete(oldestKey);
    }
    previewCache.set(key, entry);
    return entry;
  } catch {
    return { flower: null };
  }
}

const emit = defineEmits(['mint-lineage']);
const store = useStore();
const uiStore = useUiStore();
const { tonConnectUI } = useTonConnectUI();

const tab = ref('commissions');
const specimenSubView = ref('list');
const actOneOpen = ref(Boolean(store.cjmState.activeChapter));
const selectedNodeId = ref(store.labActiveNodeId || store.lineages[0]?.nodeId || null);
const seedInput = ref('');
const confirmDeleteId = ref(null);
const copiedSeedId = ref(null);

let deleteTimer = null;
let copySeedTimer = null;

onMounted(() => {
  if (!store.cjmState.claimableCommission && !store.cjmState.activeChapter && store.lineages.length > 1) {
    actOneOpen.value = false;
  }
});

onBeforeUnmount(() => {
  clearTimeout(deleteTimer);
  clearTimeout(copySeedTimer);
});

const tabs = computed(() => [
  {
    id: 'commissions',
    label: 'Commissions & Atlas',
    badge: `${store.cjmState.atlas.discoveredCount}`,
    dot: store.cjmState.claimableCommission
      ? 'var(--ed-gold)'
      : store.cjmState.activeChapter
        ? 'var(--ed-emerald)'
        : null,
  },
  {
    id: 'specimens',
    label: 'Specimens & Tree',
    badge: String(store.lineages.length),
    dot: null,
  },
  {
    id: 'market',
    label: 'Market & Seeds',
    badge: store.marketTotal ? String(store.marketTotal) : null,
    dot: store.tonProofStatus === 'ready' ? 'var(--ed-emerald)' : null,
  },
]);

function selectTab(id) {
  tab.value = id;
  if (id === 'market') {
    void store.fetchTonMarket();
  }
}

function rgbCss(rgb) {
  const arr = Array.isArray(rgb) ? rgb : [0.5, 0.5, 0.5];
  return `rgb(${arr.map((c) => Math.round((Number(c) || 0) * 255)).join(',')})`;
}

const recordCards = computed(() => {
  const r = store.cjmState.atlas.records;
  return [
    {
      id: 'height',
      label: 'Tallest Canopy',
      display: `${Math.round((r.maxHeight?.value || 0) * 100)} cm`,
      holder: r.maxHeight?.holder,
      season: r.maxHeight?.season,
    },
    {
      id: 'cascade',
      label: 'Max Overhang',
      display: `${Math.round((r.maxCascade?.value || 0) * 100)} cm`,
      holder: r.maxCascade?.holder,
      season: r.maxCascade?.season,
    },
    {
      id: 'cells',
      label: 'Largest Manifold',
      display: `${Math.round(r.maxCells?.value || 0)} cells`,
      holder: r.maxCells?.holder,
      season: r.maxCells?.season,
    },
    {
      id: 'lum',
      label: 'Peak Luminescence',
      display: `${Math.round((r.maxLuminescence?.value || 0) * 100)}%`,
      holder: r.maxLuminescence?.holder,
      season: r.maxLuminescence?.season,
    },
    {
      id: 'pollen',
      label: 'Peak Pollen Flux',
      display: Number(r.maxPollenFlux?.value || 0).toFixed(2),
      holder: r.maxPollenFlux?.holder,
      season: r.maxPollenFlux?.season,
    },
    {
      id: 'gen',
      label: 'Highest Generation',
      display: `G${Math.round(r.maxGeneration?.value || 0)}`,
      holder: r.maxGeneration?.holder,
      season: r.maxGeneration?.season,
    },
  ];
});

const nameByNodeId = computed(() => {
  const map = new Map();
  for (const item of store.lineages) map.set(item.nodeId, item.name);
  return map;
});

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
  if (!item) return { flower: null };
  const livePlanted = plantedFlowerByNodeId.value.get(item.nodeId);
  if (livePlanted && livePlanted.age >= 4) return { flower: livePlanted };
  if (store.labActiveNodeId === item.nodeId && store.labFlowerRef && store.labFlowerRef.age >= 4) {
    return { flower: store.labFlowerRef };
  }
  return getOrBuildCachedPreview(item, store.activeShrineContext);
}

function formatAncestryBadge(item) {
  const count = item.parentNodeIds?.length || 0;
  if (count === 0) return 'Wild / Founder';
  if (count === 1) return 'Self-Mutated';
  return '2-Parent Cross';
}

function formatParentNames(item) {
  if (!Array.isArray(item.parentNodeIds) || !item.parentNodeIds.length) return '';
  const resolved = item.parentNodeIds.map((pid) => nameByNodeId.value.get(pid)).filter(Boolean);
  if (resolved.length) return resolved.join(' × ');
  return item.parentNodeIds.length === 1 ? '1 parent' : `${item.parentNodeIds.length} parents`;
}

const specimenCards = computed(() =>
  store.lineages.map((item) => ({
    ...item,
    preview: resolvePreview(item),
    ancestryBadge: formatAncestryBadge(item),
    parentNames: formatParentNames(item),
    isPlanted: plantedFlowerByNodeId.value.has(item.nodeId),
    isInLab: store.labActiveNodeId === item.nodeId,
  })),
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

const shortWalletAddress = computed(() => shortAddr(store.profile?.walletAddress));

function shortAddr(addrRaw) {
  const addr = String(addrRaw || '').trim();
  if (!addr) return '';
  if (addr.length <= 16) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-6)}`;
}

function openInTree(nodeId) {
  selectedNodeId.value = nodeId;
  specimenSubView.value = 'tree';
}

function onDeleteLineage(nodeId) {
  if (confirmDeleteId.value !== nodeId) {
    confirmDeleteId.value = nodeId;
    clearTimeout(deleteTimer);
    deleteTimer = setTimeout(() => { confirmDeleteId.value = null; }, 3500);
    return;
  }
  confirmDeleteId.value = null;
  store.deleteLineage(nodeId);
  if (selectedNodeId.value === nodeId) {
    selectedNodeId.value = store.lineages[0]?.nodeId || null;
  }
}

async function copyLineageSeed(nodeId) {
  const code = store.exportSeedCode(nodeId);
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    copiedSeedId.value = nodeId;
    clearTimeout(copySeedTimer);
    copySeedTimer = setTimeout(() => { copiedSeedId.value = null; }, 2000);
    uiStore.addToast({
      type: 'success',
      title: 'EDENICA1 Seed Copied',
      message: 'Share this seed code or paste it into any Edenica sanctuary.',
    });
  } catch {
    tab.value = 'market';
    seedInput.value = code;
    uiStore.addToast({
      type: 'info',
      title: 'Seed Placed in Input Box',
      message: 'Copy the EDENICA1 seed code from the Seed Exchange box.',
    });
  }
}

function onImportSeed() {
  if (!seedInput.value.trim()) return;
  try {
    const newId = store.importSeedCode(seedInput.value);
    seedInput.value = '';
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
