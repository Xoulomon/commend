<script lang="ts">
  let {
    checked = $bindable(),
    label,
    disabled = false,
  }: { checked: boolean; label: string; disabled?: boolean } = $props();
</script>

<label class={{ disabled }}>
  <input type="checkbox" role="switch" bind:checked {disabled} />
  <span>{label}</span>
</label>

<style>
  label {
    display: inline-flex;
    gap: 10px;
    align-items: center;
    min-height: 32px;
    cursor: pointer;
  }
  input {
    appearance: none;
    flex: none;
    position: relative;
    width: 44px;
    height: 24px;
    margin: 0;
    border: 2px solid var(--edge, var(--line));
    border-radius: 6px;
    cursor: inherit;
  }
  input::before {
    content: '';
    position: absolute;
    inset: 2px auto 2px 2px;
    width: 16px;
    border-radius: 3px;
    background: var(--edge, var(--line));
  }
  input:checked {
    background: var(--edge, var(--line));
  }
  input:checked::before {
    left: 22px;
    background: var(--on-edge, var(--court-deep));
  }
  label:hover span {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  input:active::before {
    width: 19px;
  }
  .disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }
  .disabled input {
    border-style: dashed;
  }
</style>
