<template>
  <Card variant="glow" padding="md">
    <div class="referral-section">
      <h3 class="section-title">REFERRAL.PROGRAM</h3>
      
      <!-- Referral Stats -->
      <div class="referral-stats">
        <div class="stats-info">
          <h4 class="stats-label">Active Referrals</h4>
          <p class="stats-description">Earn 10% of their DNA points</p>
        </div>
        <div class="stats-count">
          <span class="count-number">{{ store.referrals }}</span>
        </div>
      </div>
      
      <!-- Referral Code -->
      <Card variant="bordered" padding="md" class="referral-code-card">
        <div class="referral-code">
          <span class="code-label">YOUR REFERRAL CODE:</span>
          <span class="code-value">{{ store.referralCode }}</span>
        </div>
      </Card>
      
      <!-- Share Button -->
      <Button
        variant="primary"
        size="md"
        class="share-button"
        @click="handleShare"
      >
        SHARE.INVITE()
      </Button>
    </div>
  </Card>
</template>

<script setup lang="ts">
import { useStore } from '../../store/index.js';
import Card from '../ui/Card.vue';
import Button from '../ui/Button.vue';

const store = useStore();

const handleShare = () => {
  console.log('Sharing referral code...');
}
</script>

<style scoped>
.referral-section {
  @apply space-y-4;
}

.section-title {
  @apply text-primary-500 font-mono font-normal text-sm;
}

.referral-stats {
  @apply flex justify-between items-center;
}

.stats-info {
  @apply flex-1;
}

.stats-label {
  @apply text-white font-mono text-sm;
}

.stats-description {
  @apply text-dark-400 text-xs font-mono;
}

.stats-count {
  @apply flex-shrink-0;
}

.count-number {
  @apply text-primary-500 font-mono font-normal text-2xl;
}

.referral-code-card {
  @apply bg-dark-850;
}

.referral-code {
  @apply space-y-2;
}

.code-label {
  @apply text-dark-400 text-xs font-mono block;
}

.code-value {
  @apply text-primary-500 font-sans text-sm block;
}

.share-button {
  @apply w-full;
}
</style>