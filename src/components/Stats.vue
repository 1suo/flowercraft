<template>
  <div class="stats stats-vertical w-full bg-transparent p-0">
    <div class="stats w-full">
      <div class="stat w-1/2">
        <div class="stat-value m-0 items-baseline align-middle sm:text-sm">
          <label class="swap swap-flip text-4xl sm:text-lg">
            <!-- this hidden checkbox controls the state -->
            <input type="checkbox" />
            <div class="swap-on">F</div>
            <div class="swap-off">U</div>
          </label>
          $89,400
        </div>
      </div>

      <div class="stat border-none">
        <div class="stat-actions ">
          <button class="btn btn-sm">GET</button>
        </div>
      </div>
    </div>
    <div class="stats w-full bg-inherit border-none">
      <div class="stat w-1/2">
        <div class="stat-figure text-primary">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            class="inline-block h-8 w-8 stroke-current"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
            ></path>
          </svg>
        </div>
        <div class="stat-title">Level</div>
        <div class="stat-value text-primary">25</div>
        <div class="stat-desc">
          <progress
            class="progress progress-primary"
            value="25"
            max="100"
          ></progress>
          <br />
          <span>5 flowes to next level</span>
        </div>
      </div>

      <div class="stat w-1/2 border-none">
        <div class="stat-figure text-warning">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            class="inline-block h-8 w-8 stroke-current"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M13 10V3L4 14h7v7l9-11h-7z"
            ></path>
          </svg>
        </div>
        <div class="stat-title">Pollen/second</div>
        <div class="stat-value text-warning">12K</div>
        <div class="stat-desc">Top 10% players</div>
      </div>
    </div>
  </div>
</template>
