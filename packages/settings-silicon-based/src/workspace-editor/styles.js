/**
 * The appearance editor uses the official Modal, Button and icon primitives.
 * This sheet only lays out the feature-specific composition (sections and
 * icon/color choice tiles) with host semantic tokens.
 */
export const styles = `
.wsed-dialog.wsed-dialog {
  width: min(560px, 100%);
  max-height: 100%;
}

.wsed-content.wsed-content {
  overflow-y: auto;
  overscroll-behavior: contain;
}

.wsed-form {
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
  padding-bottom: 4px;
}

.wsed-lede {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}

.wsed-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.wsed-section-title {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}

.wsed-icon-grid,
.wsed-color-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.wsed-icon-choice {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}

.wsed-icon-choice[aria-pressed='true'] {
  border: 1px solid var(--wsed-choice-color, var(--dsw-alias-state-business-primary));
  color: var(--wsed-choice-color, var(--dsw-alias-state-business-primary));
  background: var(--dsw-alias-interactive-bg-hover);
}

.wsed-color-choice {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 4px;
  border: 1px solid transparent;
  border-radius: 50%;
  corner-shape: round;
  background: transparent;
  cursor: pointer;
}

.wsed-color-choice[aria-pressed='true'] {
  border-color: var(--dsw-alias-state-business-primary);
}

.wsed-swatch {
  display: block;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--wsed-swatch-color);
  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);
}

.wsed-swatch[data-system='true'] {
  background: linear-gradient(
    135deg,
    var(--dsw-alias-label-tertiary) 0 50%,
    var(--dsw-alias-state-business-primary) 50% 100%
  );
}

.wsed-error {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary);
}

@media (hover: hover) {
  .wsed-icon-choice:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }

  .wsed-icon-choice[aria-pressed='true']:hover {
    color: var(--wsed-choice-color, var(--dsw-alias-state-business-primary));
  }
}

.wsed-icon-choice:focus-visible,
.wsed-color-choice:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}

.wsed-icon-choice:disabled,
.wsed-color-choice:disabled {
  opacity: 0.5;
  cursor: default;
}

@media (prefers-reduced-motion: reduce) {
  .wsed-icon-choice,
  .wsed-color-choice {
    transition: none;
  }
}

@media (max-width: 520px) {
  .wsed-form {
    gap: 20px;
  }
}
`
