<script lang="ts">
  import Frame from '#lib/ui/Frame.svelte';
  let { data, children } = $props();
</script>

<Frame network={data.network} user={data.user} isMainnetOn={data.isMainnetOn} isDemo={data.isDemo}>
  {@render children()}
</Frame>
